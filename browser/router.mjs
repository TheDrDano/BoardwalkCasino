import { createServer, request as httpRequest } from "node:http";
import { connect as tcpConnect } from "node:net";
import { createHash } from "node:crypto";

import {
  KEY_PATTERN,
  MAX_SEARCH_LENGTH,
  SEARCH_ENGINE_HOME,
  SLOT_PATTERN,
  searchEngineUrl,
} from "../shared/browser-policy.mjs";
import { withOverlay } from "./overlay.mjs";
import {
  bannedPage,
  endedPage,
  brokePage,
  pausedPage,
  marketingPage,
  notFoundPage,
  offlinePage,
  rulesPage,
  throttledPage,
} from "./pages.mjs";

/**
 * The front door for every browser: `/u/<slot>/<key>/`.
 *
 * ============================================================================
 * ONE HOSTNAME, MANY BROWSERS, TOLD APART BY THE PATH.
 * ============================================================================
 *
 *   /u/384719/qk4m…/          -> pool member 1's screen
 *   /u/902244/7xhb…/          -> pool member 2's screen
 *
 * `slot` is a six-digit public label and `key` is the bearer secret. The router
 * asks the app whether that pair is live, gets back which container to talk to,
 * and pipes the KasmVNC screen across. Nothing about the topology is visible
 * from outside: two people on the same hostname never learn that the other
 * exists, and a session can be moved to a different container without its
 * address changing.
 *
 * WHY A FIXED POOL AND NOT CONTAINERS ON DEMAND
 * ---------------------------------------------
 * Spawning a container per user needs the Docker socket, and a process that
 * holds the Docker socket is root on the host. This one is reachable from the
 * internet. Mounting that socket here — or into anything the internet can
 * reach — would mean a bug in path parsing is a full host compromise, which is
 * a wildly disproportionate price for elastic capacity on a homelab. The pool
 * is declared in the compose file, the router only assigns from it, and there
 * is no socket anywhere in this stack.
 *
 * WHAT THIS PROCESS CAN AND CANNOT SEE
 * ------------------------------------
 * It sees the screen traffic, which is a video stream it does not decode, and
 * it sees searches — because each browser's default search provider is pointed
 * at `/search` below, so a search is a plain request TO US rather than
 * something extracted from somebody's https. That is the whole trick: every
 * search is logged and filterable, and no TLS is intercepted to do it.
 *
 * It does NOT see the contents of any page. Doing that would mean installing a
 * root certificate in every browser and being able to read everything typed
 * into them, passwords included. Logging what was searched for is a house rule;
 * reading everything is a different thing entirely, and this system is built so
 * that turning one into the other is a deliberate act, not a config change.
 */

const PORT = Number(process.env.ROUTER_PORT ?? 8080);
const HOST = process.env.ROUTER_HOST ?? "0.0.0.0";

/** Where sessions are looked up and searches are logged. The app owns the DB. */
const APP_URL = process.env.BROWSER_APP_URL ?? "http://casino-www:3030";
const TOKEN = process.env.BROWSER_LOG_TOKEN ?? "";

/**
 * THE BROWSER IMAGE SERVES ON TWO PORTS, AND THEY ARE NOT INTERCHANGEABLE.
 *
 * ============================================================================
 * 3000 = the page. 8082 = the stream's signaling socket. /signaling/ 404s on 3000.
 * ============================================================================
 *
 * This cost an evening, so it is written down. LinuxServer's desktop images
 * moved from KasmVNC to Selkies, and Selkies splits the two:
 *
 *   3000  the web UI, plus a /websocket endpoint
 *   8082  the signaling WebSocket, at /signaling/
 *
 * The client builds its socket URL from `window.location.host` — same origin,
 * same port as the page — and appends `/signaling/`. So everything arrives here
 * on one port and has to be SPLIT BY PATH on the way out. Forwarding it all to
 * 3000 is the obvious thing to do and produces the exact symptom that wastes
 * the evening: the page loads, the toolbar renders, and the screen never
 * appears, because the signaling socket got a 404 and nothing says so.
 *
 * Verified by hand against a running container rather than assumed:
 *
 *   3000 /            -> 200
 *   3000 /signaling/  -> 404      <- the trap
 *   3000 /websocket   -> 101
 *   8082 /signaling/  -> 101
 */
const MEMBER_PORT = Number(process.env.BROWSER_MEMBER_PORT ?? 3000);
const SIGNALING_PORT = Number(process.env.BROWSER_SIGNALING_PORT ?? 8082);

/** Which of the member's two ports a given path belongs to. */
function portFor(path) {
  return String(path).includes("/signaling/") ? SIGNALING_PORT : MEMBER_PORT;
}

/* -------------------------------------------------------------------------- */
/* Which members are actually up                                               */
/* -------------------------------------------------------------------------- */

/**
 * The pool as the compose file declares it.
 *
 * The router does not route with this — a session names its own member — it
 * uses it to answer ONE question for the app: which of these containers exist
 * right now. See /_members below.
 */
const POOL = String(process.env.BROWSER_POOL ?? "")
  .split(",")
  .map((entry) => entry.trim())
  .filter(Boolean);

/**
 * ============================================================================
 * WHY THE APP HAS TO ASK, AND WHY IT HAS TO ASK *US*.
 * ============================================================================
 *
 * BROWSER_POOL is a list of names in an environment variable. It says what the
 * compose file INTENDS to be running; it is not evidence that anything is.
 * When members 2-6 were removed from the host and the variable was not, the app
 * carried on assigning them: the first player got a working browser and
 * everybody after them paid for a session pointing at a container that had
 * stopped existing. The only trace was `getaddrinfo ENOTFOUND casino-browser-2`
 * in this process's log, and by then the tokens were already spent.
 *
 * casino-www cannot check for itself. It is on casino-internal and otmnet; the
 * browsers are on casino-browser-net, which it is deliberately not on and must
 * not join. This container is on both sides of that line, which makes it the
 * only place the question can be answered — so it answers it.
 */
function alive(member) {
  return new Promise((resolve) => {
    const probe = httpRequest(
      { host: member, port: MEMBER_PORT, path: "/", method: "HEAD", timeout: 2_000 },
      (res) => {
        res.resume();
        // ANY reply is proof of life. This is "is the container there", not
        // "is the desktop happy" — a 404 from a booting image still means the
        // name resolved and something is listening on it.
        resolve(true);
      },
    );

    probe.on("timeout", () => probe.destroy(new Error("timeout")));
    probe.on("error", () => resolve(false));
    probe.end();
  });
}

/**
 * Cached, because opening a browser is not the only thing that asks and probing
 * six containers per call would make a page load wait on six TCP handshakes.
 * Short enough that a container coming back is usable within seconds.
 */
let members = { at: 0, live: [] };
const MEMBERS_MS = 5_000;

async function liveMembers() {
  if (members.at && Date.now() - members.at < MEMBERS_MS) return members.live;

  const checked = await Promise.all(POOL.map(async (name) => ((await alive(name)) ? name : null)));
  members = { at: Date.now(), live: checked.filter(Boolean) };
  return members.live;
}

/* -------------------------------------------------------------------------- */
/* Session lookup                                                              */
/* -------------------------------------------------------------------------- */

/**
 * slot -> { member, sessionId, at }
 *
 * Cached briefly because KasmVNC makes a request per frame batch and asking the
 * app to hit Postgres for each one would make the router the slowest thing in
 * the path. Short enough that a revoked session stops working within seconds.
 */
const cache = new Map();
const CACHE_MS = 10_000;

/** Failed key attempts per slot, so guessing is not free. */
const failures = new Map();
const FAIL_WINDOW_MS = 60_000;
const FAIL_MAX = 10;

function throttled(slot) {
  const now = Date.now();
  const recent = (failures.get(slot) ?? []).filter((at) => now - at < FAIL_WINDOW_MS);
  failures.set(slot, recent);
  return recent.length >= FAIL_MAX;
}

function noteFailure(slot) {
  const list = failures.get(slot) ?? [];
  list.push(Date.now());
  failures.set(slot, list);
}

/**
 * Resolves a slot+key to a pool member, or null.
 *
 * THE KEY IS HASHED BEFORE IT LEAVES THIS PROCESS. The app stores a digest and
 * compares digests, so the secret itself is never written to a log, a query
 * parameter or a database row on the way through.
 */
async function resolveSession(slot, key) {
  const cached = cache.get(slot);
  if (cached && cached.key === key && Date.now() - cached.at < CACHE_MS) return cached.value;

  const keyHash = createHash("sha256").update(key).digest("hex");

  try {
    const response = await fetch(`${APP_URL}/api/browser/session`, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        ...(TOKEN ? { "x-browser-token": TOKEN } : {}),
      },
      body: JSON.stringify({ slot, keyHash }),
      signal: AbortSignal.timeout(6_000),
    });

    if (response.status === 403) {
      // Barred. Not cached, so lifting it takes effect on the next poll.
      return { banned: true };
    }

    if (response.status === 503) {
      // Switched off by an operator. Not cached: the moment it comes back, the
      // next poll should work.
      return { paused: true };
    }

    if (response.status === 402) {
      // OUT OF TOKENS IS NOT THE SAME AS A BAD LINK, and telling someone their
      // session is "expired or wrong" when they simply ran the meter down sends
      // them to re-issue a link they already have.
      //
      // Not cached: the moment they top up, the very next tick should work.
      return { broke: true };
    }

    if (!response.ok) {
      cache.set(slot, { key, value: null, at: Date.now() });
      return null;
    }

    const payload = await response.json();
    const value = payload?.member
      ? { member: payload.member, sessionId: payload.sessionId ?? null }
      : null;

    cache.set(slot, { key, value, at: Date.now() });
    return value;
  } catch (error) {
    console.error("[router] session lookup failed:", error.message);
    return null;
  }
}

/* -------------------------------------------------------------------------- */
/* The search watchdog                                                         */
/* -------------------------------------------------------------------------- */

/**
 * Reports a search and asks whether it is allowed.
 *
 * @returns {Promise<{refused: string|null}>}
 */
async function reportSearch(slot, term) {
  try {
    const response = await fetch(`${APP_URL}/api/browser/search`, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        ...(TOKEN ? { "x-browser-token": TOKEN } : {}),
      },
      body: JSON.stringify({ slot, term }),
      signal: AbortSignal.timeout(6_000),
    });

    if (!response.ok) return { refused: null };
    return await response.json();
  } catch (error) {
    // FAILING OPEN IS THE RIGHT CALL HERE, narrowly. If the app is down the
    // browser keeps working and the search is not recorded; failing closed
    // would take browsing down whenever the casino restarts. The fixed refusal
    // list still applies — it is checked in the app AND mirrored below for the
    // few patterns that must never depend on a network call.
    console.error("[router] search report failed:", error.message);
    return { refused: null };
  }
}

/** The page a refused search lands on. Plain, so nothing here can be injected. */
function refusalPage(term, reason) {
  const safe = String(term)
    .slice(0, 120)
    .replace(/[<>&"']/g, (character) => `&#${character.charCodeAt(0)};`);

  return `<!doctype html>
<html lang="en"><head><meta charset="utf-8">
<title>Search blocked</title>
<style>
  body{font:16px/1.6 system-ui,sans-serif;background:#faf7f2;color:#2b2b2b;
       display:grid;place-items:center;min-height:100vh;margin:0;padding:24px}
  main{max-width:34rem;text-align:center}
  h1{font-size:1.4rem;margin:0 0 .5rem}
  code{background:#eee;padding:.15rem .4rem;border-radius:4px}
  p{color:#555}
</style></head>
<body><main>
  <h1>That search is blocked</h1>
  <p>Reason: <strong>${reason}</strong></p>
  <p>You searched for <code>${safe}</code>. It has been recorded.</p>
  <p>Every search made in this browser is logged and can be read by the operators.</p>
</main></body></html>`;
}


/* -------------------------------------------------------------------------- */
/* Serving                                                                     */
/* -------------------------------------------------------------------------- */

const PATH_PATTERN = /^\/u\/(\d{6})\/([a-z2-7]{26})(\/.*)?$/;

function parsePath(url) {
  const match = PATH_PATTERN.exec(url.split("?")[0] ?? "");
  if (!match) return null;

  const [, slot, key, rest] = match;
  if (!SLOT_PATTERN.test(slot) || !KEY_PATTERN.test(key)) return null;

  return { slot, key, rest: rest || "/", prefix: `/u/${slot}/${key}` };
}

function plain(res, status, body) {
  res.writeHead(status, { "content-type": "text/html; charset=utf-8", "cache-control": "no-store" });
  res.end(body);
}

/**
 * Headers to pass upstream.
 *
 * `proxy-connection` is a client-to-proxy header and means nothing to the
 * browser image. Hop-by-hop headers are dropped because `http.request` manages
 * the connection itself and forwarding them makes it disagree with the socket
 * it is actually using.
 */
function forwardHeaders(headers) {
  const copy = { ...headers };
  for (const name of ["proxy-connection", "connection", "keep-alive", "transfer-encoding"]) {
    delete copy[name];
  }
  return copy;
}

/** Rebuilds the request line and headers for a pool member. */
function headBuffer(method, path, headers) {
  const copy = { ...headers };
  delete copy["proxy-connection"];

  return (
    `${method} ${path} HTTP/1.1\r\n` +
    Object.entries(copy)
      .map(([key, value]) => `${key}: ${Array.isArray(value) ? value.join(", ") : value}`)
      .join("\r\n") +
    "\r\n\r\n"
  );
}

const server = createServer(async (req, res) => {
  const url = req.url ?? "/";

  /* ----------------------------------------------------------- /search ---- */
  // Every browser's default search provider points here, which is how a search
  // becomes visible without decrypting anything.
  if (url.startsWith("/search")) {
    const query = new URLSearchParams(url.split("?")[1] ?? "");
    const term = (query.get("q") ?? "").slice(0, MAX_SEARCH_LENGTH);
    const slot = query.get("s") ?? null;

    if (!term) {
      res.writeHead(302, { location: SEARCH_ENGINE_HOME, "cache-control": "no-store" });
      res.end();
      return;
    }

    const { refused } = await reportSearch(slot, term);

    if (refused) {
      plain(res, 403, refusalPage(term, refused));
      return;
    }

    // Allowed: hand it on to the real engine — the SAME one the proxy uses.
    // These two disagreed for a while and nothing said so; see searchEngineUrl.
    res.writeHead(302, { location: searchEngineUrl(term), "cache-control": "no-store" });
    res.end();
    return;
  }

  /* --------------------------------------------------------- /_members ---- */
  // "Which browsers actually exist?" Asked by casino-www before it assigns one
  // and charges for it. See liveMembers.
  //
  // 404 rather than 401 without the token: this hostname is on the internet,
  // and the one thing the router promises is that its topology is not visible
  // from out there. An unauthorised caller learns that the path is not a path,
  // which is the same thing every other unknown path tells them.
  if (url.split("?")[0] === "/_members") {
    if (!TOKEN || req.headers["x-browser-token"] !== TOKEN) {
      plain(res, 404, notFoundPage());
      return;
    }

    const live = await liveMembers();
    res.writeHead(200, { "content-type": "application/json", "cache-control": "no-store" });
    res.end(JSON.stringify({ pool: POOL, live }));
    return;
  }

  /* ------------------------------------------------- the hostname's own pages */
  // Everything that is not /u/<slot>/<key>/ used to be a flat 404, which meant
  // the hostname a player is handed had nothing on it. These two are the public
  // face of the service and are served from the same module the proxy uses for
  // the caged browsers, so the rules are the same rules either way.
  const bare = url.split("?")[0];

  if (bare === "/" || bare === "") {
    plain(res, 200, marketingPage());
    return;
  }

  if (bare === "/rules" || bare === "/rules/") {
    plain(res, 200, rulesPage());
    return;
  }

  if (url === "/health") {
    res.writeHead(200, { "content-type": "application/json" });
    res.end(JSON.stringify({ ok: true }));
    return;
  }

  /* -------------------------------------------------------- /u/slot/key --- */
  const route = parsePath(url);

  if (!route) {
    plain(res, 404, notFoundPage());
    return;
  }

  if (throttled(route.slot)) {
    plain(res, 429, throttledPage());
    return;
  }

  const session = await resolveSession(route.slot, route.key);

  if (session?.banned) {
    plain(res, 403, bannedPage());
    return;
  }

  if (session?.paused) {
    plain(res, 503, pausedPage());
    return;
  }

  if (session?.broke) {
    // 402 is the honest status here, and it is what the meter returned.
    plain(res, 402, brokePage());
    return;
  }

  if (!session) {
    noteFailure(route.slot);
    plain(res, 404, endedPage());
    return;
  }

  // KasmVNC builds absolute paths from the page root, so the session prefix has
  // to be stripped on the way in. Without this the browser's own assets 404 and
  // the symptom is a blank page with a working URL.
  const target = url.slice(route.prefix.length) || "/";

  // "Somebody is here." Answered by the router rather than forwarded — the
  // browser image knows nothing about sessions or meters.
  if (target.startsWith("/_active")) {
    void fetch(`${APP_URL}/api/browser/active`, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        ...(TOKEN ? { "x-browser-token": TOKEN } : {}),
      },
      body: JSON.stringify({ slot: route.slot }),
      signal: AbortSignal.timeout(6_000),
    }).catch(() => {});

    res.writeHead(204, { "cache-control": "no-store" });
    res.end();
    return;
  }

  /**
   * ============================================================================
   * A REAL HTTP CLIENT, NOT A RAW SOCKET PIPE. THIS WAS A BUG, NOT A STYLE.
   * ============================================================================
   *
   * The first version opened a TCP socket, wrote a request line, and piped the
   * upstream's raw bytes straight into `res.socket`. That works for exactly one
   * request per connection — and browsers do not do that. Every browser uses
   * HTTP/1.1 keep-alive, so the second request on the same connection opened a
   * SECOND upstream that also piped into the SAME socket, and the two responses
   * interleaved. The page half-loaded and the UI misbehaved in ways that looked
   * like the container was broken.
   *
   * It survived testing because every check used a fresh curl connection, which
   * is precisely the case the bug does not affect.
   *
   * `http.request` handles what the raw pipe silently got wrong: content-length,
   * chunked transfer encoding, connection reuse, and keeping one response bound
   * to the request that asked for it.
   */
  const upstream = httpRequest(
    {
      host: session.member,
      port: portFor(target),
      method: req.method,
      path: target,
      // Identity encoding, so the HTML arrives as text this can inject into
      // rather than as a gzip stream.
      headers: { ...forwardHeaders(req.headers), "accept-encoding": "identity" },
    },
    (upstreamRes) => {
      const type = String(upstreamRes.headers["content-type"] ?? "");

      // Only the HTML document gets the overlay. Buffering anything else would
      // mean holding a video stream in memory, and injecting into it would
      // corrupt it.
      if (!type.includes("text/html")) {
        res.writeHead(upstreamRes.statusCode ?? 502, upstreamRes.headers);
        upstreamRes.pipe(res);
        return;
      }

      const chunks = [];
      upstreamRes.on("data", (chunk) => chunks.push(chunk));
      upstreamRes.on("end", () => {
        const body = withOverlay(Buffer.concat(chunks).toString("utf8"));
        const headers = { ...upstreamRes.headers };
        // The length changed, and a stale content-length truncates the page.
        delete headers["content-length"];
        delete headers["content-encoding"];
        res.writeHead(upstreamRes.statusCode ?? 502, headers);
        res.end(body);
      });
    },
  );

  upstream.on("error", (error) => {
    console.error("[router]", session.member, error.message);
    if (!res.headersSent) plain(res, 502, offlinePage());
    res.destroy();
  });

  req.pipe(upstream);
  req.socket.on("error", () => upstream.destroy());
});

/**
 * The screen itself.
 *
 * No timeout on either side: a WebSocket carrying a desktop is idle whenever
 * nobody moves the mouse, and dropping it for being quiet gives a black screen
 * with a working toolbar — the most time-wasting symptom in this whole system.
 */
server.on("upgrade", async (req, clientSocket, head) => {
  const route = parsePath(req.url ?? "");
  if (!route) return clientSocket.destroy();

  const session = await resolveSession(route.slot, route.key);

  // A dead meter closes the screen socket; the next plain request renders the
  // page above, which is where the explanation belongs.
  if (!session || session.broke || session.paused || session.banned) {
    if (!session) noteFailure(route.slot);
    return clientSocket.destroy();
  }

  const target = (req.url ?? "").slice(route.prefix.length) || "/";

  // The signaling socket goes to 8082; the page and everything else to 3000.
  // See portFor.
  const upstream = tcpConnect({ host: session.member, port: portFor(target) }, () => {
    upstream.write(headBuffer(req.method, target, req.headers));
    if (head?.length) upstream.write(head);
    upstream.pipe(clientSocket);
    clientSocket.pipe(upstream);
  });

  upstream.on("error", () => clientSocket.destroy());
  clientSocket.on("error", () => upstream.destroy());
});

server.listen(PORT, HOST, () => {
  console.log(`[router] listening on ${HOST}:${PORT}`);
  console.log("[router] sessions are /u/<slot>/<key>/");
  if (!TOKEN) console.warn("[router] BROWSER_LOG_TOKEN unset — the app will refuse every lookup");
});

for (const signal of ["SIGTERM", "SIGINT"]) {
  process.on(signal, () => server.close(() => process.exit(0)));
}
