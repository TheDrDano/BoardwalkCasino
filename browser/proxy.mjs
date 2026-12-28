import { createServer, request as httpRequest } from "node:http";
import { connect as tcpConnect } from "node:net";
import { lookup as dnsLookup } from "node:dns";
import { connect as tlsConnect, rootCertificates } from "node:tls";
import { readFileSync } from "node:fs";
import { URL } from "node:url";

import { ALLOWED_SCHEMES, checkTarget, isPublicAddress } from "../shared/netguard.mjs";
import {
  MAX_SEARCH_LENGTH,
  SEARCH_ENGINE_HOME,
  searchEngineUrl,
} from "../shared/browser-policy.mjs";
import { findMembers } from "./members.mjs";
import { blockedSearchPage, marketingPage, notFoundPage, rulesPage } from "./pages.mjs";

/**
 * The proxy the browser is forced through, and the watchdog that records it.
 *
 * ============================================================================
 * THE BROWSER HAS NO OTHER WAY OUT. THAT IS THE WHOLE DESIGN.
 * ============================================================================
 *
 * `casino-browser` sits alone on an `internal: true` Docker network. It has no
 * default route: not to the internet, not to the LAN, not to the casino
 * database. The only thing it can reach is this process. So this is not a proxy
 * in the "convenient place to add a filter" sense — it is the only path out,
 * and a request it refuses is a request that does not happen.
 *
 * WHY THAT MATTERS MORE HERE THAN ANYWHERE ELSE IN THIS PRODUCT
 * ------------------------------------------------------------
 * Everything else that fetches on a user's behalf can check a URL against a
 * list. A real browser cannot: a person types the destination, and any page
 * that loads can then request anything it likes. There is no allowlist to check
 * against, so the control has to be about WHERE a socket may go — which is
 * `shared/netguard.mjs`, applied here at connect time.
 *
 * The host this runs on shares a LAN with Proxmox, a game server and four
 * products' Postgres instances. Without this, the first thing anyone types into
 * that browser is `192.168.1.1`.
 *
 * WHAT THIS PROCESS DELIBERATELY DOES NOT HAVE
 * --------------------------------------------
 * A database connection. It is the container with internet egress, so it holds
 * no `DATABASE_URL` and no session secret. Watchdog lines are POSTed to
 * `casino-www`, which owns the database, over an internal network with a shared
 * token. A bug here cannot read the users table.
 *
 * HTTPS IS NOT INTERCEPTED
 * ------------------------
 * `CONNECT` is tunnelled after the address check, not terminated. This process
 * sees the hostname and the byte counts, never the contents. Intercepting would
 * mean installing a root CA in the browser and being able to read everything
 * typed into it — a much larger thing to own than a list of visited hosts, and
 * not what a watchdog needs.
 */

const PORT = Number(process.env.PROXY_PORT ?? 3128);
const HOST = process.env.PROXY_HOST ?? "0.0.0.0";

/** Where watchdog lines go. The app owns the database; this process does not. */
const LOG_URL = process.env.BROWSER_LOG_URL ?? "";
const LOG_TOKEN = process.env.BROWSER_LOG_TOKEN ?? "";

const CONNECT_TIMEOUT_MS = 15_000;
/** A tunnel with nothing on it for this long is a leak, not a session. */
const IDLE_TIMEOUT_MS = 120_000;

/* -------------------------------------------------------------------------- */
/* Watchdog                                                                    */
/* -------------------------------------------------------------------------- */

/**
 * Batched, because a single page load is dozens of requests and one HTTP POST
 * each would make the proxy slower than the sites it is fetching.
 */
const pending = [];
let flushing = false;

function watch(entry) {
  pending.push({ ...entry, at: new Date().toISOString() });
  // Bound it: if the app is down, the browser keeps working and the oldest
  // lines are dropped rather than the proxy growing without limit.
  if (pending.length > 5_000) pending.splice(0, pending.length - 5_000);
}

async function flush() {
  if (flushing || pending.length === 0 || !LOG_URL) return;
  flushing = true;

  const batch = pending.splice(0, 200);

  try {
    const response = await fetch(LOG_URL, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        ...(LOG_TOKEN ? { "x-browser-token": LOG_TOKEN } : {}),
      },
      body: JSON.stringify({ entries: batch }),
      signal: AbortSignal.timeout(8_000),
    });

    if (!response.ok) throw new Error(`log endpoint returned ${response.status}`);
  } catch (error) {
    // Put them back at the front so ordering survives a blip.
    pending.unshift(...batch);
    console.error("[proxy] watchdog flush failed:", error.message);
  } finally {
    flushing = false;
  }
}

setInterval(() => void flush(), 5_000).unref?.();

/* -------------------------------------------------------------------------- */
/* The search watchdog                                                         */
/* -------------------------------------------------------------------------- */

/**
 * The name every browser's search box points at.
 *
 * ============================================================================
 * IT IS NOT A REAL HOST AND MUST NEVER BECOME ONE.
 * ============================================================================
 *
 * Each browser's Chromium policy sets its default search provider to
 * `http://search.boardwalk/?q=...`, so typing in the address bar sends the
 * query HERE, as a plain proxied request, before it goes anywhere. The proxy
 * answers it directly: the request never leaves the cage until the watchdog
 * has seen it.
 *
 * Pointing the policy at a real internal address instead would have meant
 * punching a hole in the address filter for a private host, which is the one
 * thing that filter exists to refuse. A name that resolves nowhere cannot be
 * used to reach anything even if this interception were removed.
 *
 * It is also what makes a search attributable: the request arrives on a socket
 * from a specific pool member, so we know whose browser it is without the
 * browser having to tell us.
 */
const SEARCH_HOST = "search.boardwalk";

/**
 * Where the agent in a browser's container talks to the app: whose browser it should be, and to
 * bring one or get one. Another name that resolves nowhere, answered here and passed on, because
 * a container can reach nothing but this proxy.
 */
const AGENT_HOST = "agent.boardwalk";
const AGENT_PATHS = {
  "POST /poll": "/api/browser/agent",
  "GET /saved": "/api/browser/saved",
  "PUT /saved": "/api/browser/saved",
};

/**
 * The container comes from the SOCKET and never from the request, so one browser can't ask for
 * what belongs to another. And a page can't ask at all: Chromium goes through this proxy too, but
 * a page can't send the header without permission from here, which nothing gives.
 */
function passOnAgent(req, res, url) {
  const to = AGENT_PATHS[`${req.method} ${url.pathname}`];
  const member = memberFor(req.socket);
  if (!to || !member || !LOG_URL || req.headers["x-boardwalk-agent"] !== "1") {
    req.resume();
    res.writeHead(404).end();
    return;
  }

  const session = String(req.headers["x-browser-session"] ?? "");
  const poll = to.endsWith("/agent") ? JSON.stringify({ member, held: session }) : null;
  const up = httpRequest(
    new URL(to, LOG_URL),
    {
      method: req.method,
      timeout: 60_000,
      headers: {
        "x-browser-token": LOG_TOKEN,
        "x-browser-member": member,
        "x-browser-session": session,
        ...(poll
          ? { "content-type": "application/json", "content-length": Buffer.byteLength(poll) }
          : req.headers["content-length"]
            ? { "content-length": req.headers["content-length"] }
            : {}),
      },
    },
    (answer) => {
      const length = answer.headers["content-length"];
      res.writeHead(answer.statusCode ?? 502, {
        "cache-control": "no-store",
        ...(length ? { "content-length": length } : {}),
      });
      // If it breaks off, this has to break off too, or half a browser looks like a whole one.
      answer.on("aborted", () => res.destroy());
      answer.on("error", () => res.destroy());
      answer.pipe(res);
    },
  );
  up.on("timeout", () => up.destroy(new Error("no answer")));
  up.on("error", (error) => {
    if (res.headersSent) return res.destroy();
    console.error("[proxy] the app doesn't answer an agent:", error.message);
    res.writeHead(502).end();
  });
  res.on("close", () => up.destroy());
  if (poll) {
    req.resume();
    up.end(poll);
  } else {
    req.pipe(up);
  }
}

/**
 * The service's own hostname, answered locally rather than fetched.
 *
 * ============================================================================
 * A CAGED BROWSER CANNOT REACH THIS HOSTNAME THE LONG WAY ROUND.
 * ============================================================================
 *
 * Every browser opens `http://b-casino.otmstudio.xyz/rules` on startup. Letting
 * that request leave would mean going out through Cloudflare and back in, which
 * fails twice over: there is no tunnel ingress for that hostname yet, and once
 * Cloudflare Access is in front of it a container would meet a login wall it
 * can never pass. A startup page that fails to load is worse than none.
 *
 * So the proxy answers it here, from the same module the public router renders,
 * and the request never leaves the machine. The player sees the address they
 * were told about and the content they would have got.
 */
const SITE_HOST = (process.env.BROWSER_PUBLIC_HOST ?? "b-casino.otmstudio.xyz").toLowerCase();

/**
 * Where an allowed search is sent on to.
 *
 * Imported rather than written here: the router answers the same /search on the
 * public hostname and used to send it somewhere else entirely. See
 * searchEngineUrl in shared/browser-policy.mjs.
 */
const SEARCH_ENGINE = searchEngineUrl;

/**
 * Pool member container addresses.
 *
 * ============================================================================
 * RE-RESOLVED, BECAUSE DOCKER HANDS OUT A NEW ADDRESS ON EVERY RESTART.
 * ============================================================================
 *
 * The proxy sees a request's source address, not its name, so this map is how a
 * request is attributed to a browser. Resolving it once at boot was wrong: the
 * moment a browser container is recreated it comes back on a different address,
 * every request from it stops being attributable, and both the watchdog and the
 * agent silently go quiet — no error, just nothing happening.
 *
 * So it refreshes on a timer, and immediately when an unrecognised address
 * turns up, which is the exact signal that something moved.
 */
const memberByIp = new Map();

/** Stops a burst of unknown addresses causing a burst of DNS lookups. */
let lastMapAt = 0;
const REMAP_MS = 15_000;

async function mapMembers() {
  lastMapAt = Date.now();
  let next;
  try {
    next = await findMembers();
  } catch (error) {
    // A DNS blip must not empty the map, or nothing can be told apart until the next sweep.
    console.error("[proxy] could not look for browsers:", error.message);
    return;
  }

  // Built fresh and not merged: a recreated container comes back on a new address, and its old
  // one can go to another browser. That one's searches would be logged under the wrong player.
  const before = [...memberByIp.values()].sort().join();
  memberByIp.clear();
  for (const [address, name] of next) memberByIp.set(address, name);

  const now = [...next.values()].sort();
  if (now.join() !== before) console.log(`[proxy] ${now.length} browsers: ${now.join(", ") || "none"}`);
}

// A slow heartbeat as well as the on-miss refresh, so a container that restarts
// while nobody is using it is already mapped when somebody arrives.
setInterval(() => void mapMembers(), 60_000).unref?.();

function memberFor(socket) {
  const address = String(socket?.remoteAddress ?? "").replace(/^::ffff:/, "");
  const known = memberByIp.get(address);
  if (known) return known;

  // An address we do not recognise means a container moved. Re-resolve, but not
  // more than once every REMAP_MS — a stranger hammering the proxy must not
  // turn into a DNS flood.
  if (address && Date.now() - lastMapAt > REMAP_MS) {
    lastMapAt = Date.now();
    void mapMembers();
  }

  return memberByIp.get(address) ?? null;
}

/** Asks the app to record a search and say whether it is allowed. */
async function reportSearch(member, term) {
  if (!LOG_URL) return { refused: null };

  try {
    const response = await fetch(LOG_URL.replace(/\/log$/, "/search"), {
      method: "POST",
      headers: {
        "content-type": "application/json",
        ...(LOG_TOKEN ? { "x-browser-token": LOG_TOKEN } : {}),
      },
      body: JSON.stringify({ member, term }),
      signal: AbortSignal.timeout(6_000),
    });

    if (!response.ok) return { refused: null };
    return await response.json();
  } catch (error) {
    // FAILS OPEN, narrowly and deliberately. If the app is down, browsing keeps
    // working and the search goes unrecorded; failing closed would mean a
    // casino restart takes every browser offline. The categories that must
    // never depend on a network call are checked in the app, which is also
    // where the row is written, so an outage costs visibility and not safety.
    console.error("[proxy] search report failed:", error.message);
    return { refused: null };
  }
}

/* -------------------------------------------------------------------------- */
/* Address checking                                                            */
/* -------------------------------------------------------------------------- */

/**
 * Resolves a hostname to a public address, or rejects.
 *
 * Used as the socket's own `lookup` wherever possible so there is no window
 * between checking an address and connecting to it — resolving first and
 * connecting by name afterwards lets a hostile DNS server answer differently
 * the second time, which is DNS rebinding.
 */
function safeLookup(hostname, options, callback) {
  dnsLookup(hostname, { ...options, all: true }, (error, addresses) => {
    if (error) return callback(error);

    const list = Array.isArray(addresses) ? addresses : [addresses];
    const safe = list.filter((entry) => isPublicAddress(entry.address, entry.family));

    if (safe.length === 0) {
      return callback(new Error(`${hostname} resolves only to non-public addresses`));
    }

    if (options?.all) return callback(null, safe);
    return callback(null, safe[0].address, safe[0].family);
  });
}

/* -------------------------------------------------------------------------- */
/* CONNECT — every https:// page the browser loads                            */
/* -------------------------------------------------------------------------- */

const server = createServer();

server.on("connect", (req, clientSocket, head) => {
  const [rawHost, rawPort] = String(req.url ?? "").split(":");
  const hostname = rawHost?.replace(/^\[|\]$/g, "") ?? "";
  const port = Number(rawPort ?? 443);

  const member = memberFor(clientSocket);

  const refusal = checkTarget(hostname, port);
  if (refusal) {
    watch({ kind: "connect", host: hostname, port, refused: refusal, member });
    console.warn(`[proxy] refused CONNECT ${hostname}:${port} — ${refusal}`);
    clientSocket.end("HTTP/1.1 403 Forbidden\r\n\r\n");
    return;
  }

  const upstream = tcpConnect({ host: hostname, port, lookup: safeLookup }, () => {
    watch({ kind: "connect", host: hostname, port, member });
    clientSocket.write("HTTP/1.1 200 Connection Established\r\n\r\n");
    if (head?.length) upstream.write(head);
    // Straight pipe from here. The bytes are TLS and this process cannot read
    // them, which is deliberate — see the header.
    upstream.pipe(clientSocket);
    clientSocket.pipe(upstream);
  });

  upstream.setTimeout(IDLE_TIMEOUT_MS, () => upstream.destroy());
  clientSocket.setTimeout(IDLE_TIMEOUT_MS, () => clientSocket.destroy());

  const fail = (error) => {
    watch({ kind: "connect", host: hostname, port, refused: error.message });
    clientSocket.end("HTTP/1.1 502 Bad Gateway\r\n\r\n");
    upstream.destroy();
  };

  upstream.on("error", fail);
  clientSocket.on("error", () => upstream.destroy());
});

/* -------------------------------------------------------------------------- */
/* Plain HTTP                                                                  */
/* -------------------------------------------------------------------------- */

server.on("request", (req, res) => {
  // A proxied request carries an absolute URI. A relative one means something
  // pointed a normal HTTP client at this port, not a browser using it as a
  // proxy — worth answering plainly rather than trying to serve it.
  let url;
  try {
    url = new URL(req.url ?? "");
  } catch {
    res.writeHead(400, { "content-type": "text/plain" });
    res.end("This is a proxy. Configure it as one.\n");
    return;
  }

  // The service's own pages, answered locally. See SITE_HOST.
  if (url.hostname === SITE_HOST) {
    const path = url.pathname;

    // The canary. Only ever requested when Chromium says our own origin is
    // NOT trustworthy, which means the flag has been dropped from CHROME_CLI.
    if (path === "/insecure-origin") {
      const origin = url.searchParams.get("o") ?? "unknown";
      console.warn(
        `[proxy] ORIGIN NOT TRUSTED: ${origin} — --unsafely-treat-insecure-origin-as-secure is missing from CHROME_CLI`,
      );
      watch({
        kind: "http",
        host: SITE_HOST,
        port: 80,
        path: "/insecure-origin",
        refused: "origin not trusted by the browser",
        member: memberFor(req.socket),
      });
      res.writeHead(204, { "cache-control": "no-store" });
      res.end();
      return;
    }

    if (path === "/rules" || path === "/rules/") {
      watch({ kind: "http", host: SITE_HOST, port: 80, path, member: memberFor(req.socket) });
      res.writeHead(200, { "content-type": "text/html; charset=utf-8", "cache-control": "no-store" });
      res.end(rulesPage());
      return;
    }

    if (path === "/" || path === "") {
      watch({ kind: "http", host: SITE_HOST, port: 80, path, member: memberFor(req.socket) });
      res.writeHead(200, { "content-type": "text/html; charset=utf-8", "cache-control": "no-store" });
      res.end(marketingPage());
      return;
    }

    // Any other path on this hostname is a session link, which belongs to the
    // person's own device rather than to the browser inside the cage.
    res.writeHead(404, { "content-type": "text/html; charset=utf-8" });
    res.end(notFoundPage());
    return;
  }

  if (url.hostname === AGENT_HOST) {
    passOnAgent(req, res, url);
    return;
  }

  // The search box. Answered here, never forwarded. See SEARCH_HOST.
  if (url.hostname === SEARCH_HOST) {
    const term = (url.searchParams.get("q") ?? "").slice(0, MAX_SEARCH_LENGTH).trim();
    const member = memberFor(req.socket);

    if (!term) {
      res.writeHead(302, { location: SEARCH_ENGINE_HOME, "cache-control": "no-store" });
      res.end();
      return;
    }

    void reportSearch(member, term).then(({ refused }) => {
      watch({ kind: "search", host: SEARCH_HOST, port: 80, path: term, refused, member });

      if (refused) {
        res.writeHead(403, {
          "content-type": "text/html; charset=utf-8",
          "cache-control": "no-store",
        });
        res.end(blockedSearchPage(term, refused));
        return;
      }

      res.writeHead(302, { location: SEARCH_ENGINE(term), "cache-control": "no-store" });
      res.end();
    });

    return;
  }

  if (!ALLOWED_SCHEMES.has(url.protocol)) {
    watch({ kind: "http", host: url.hostname, port: 0, refused: `scheme ${url.protocol}` });
    res.writeHead(403, { "content-type": "text/plain" });
    res.end("Scheme not allowed.\n");
    return;
  }

  const port = Number(url.port || 80);
  const refusal = checkTarget(url.hostname, port);

  if (refusal) {
    watch({ kind: "http", host: url.hostname, port, path: url.pathname, refused: refusal });
    console.warn(`[proxy] refused ${url.hostname}:${port} — ${refusal}`);
    res.writeHead(403, { "content-type": "text/plain" });
    res.end(`Refused: ${refusal}\n`);
    return;
  }

  watch({ kind: "http", host: url.hostname, port, path: url.pathname });

  const upstream = tcpConnect({ host: url.hostname, port, lookup: safeLookup }, () => {
    // Rewritten to an origin-form request line: the upstream is a web server,
    // not a proxy, and will not accept an absolute URI.
    const headers = { ...req.headers };
    delete headers["proxy-connection"];
    headers.connection = "close";

    const head =
      `${req.method} ${url.pathname}${url.search} HTTP/1.1\r\n` +
      Object.entries(headers)
        .map(([key, value]) => `${key}: ${Array.isArray(value) ? value.join(", ") : value}`)
        .join("\r\n") +
      "\r\n\r\n";

    upstream.write(head);
    req.pipe(upstream);
    upstream.pipe(res.socket);
  });

  upstream.setTimeout(IDLE_TIMEOUT_MS, () => upstream.destroy());
  upstream.on("error", (error) => {
    watch({ kind: "http", host: url.hostname, port, refused: error.message });
    if (!res.headersSent) {
      res.writeHead(502, { "content-type": "text/plain" });
      res.end("Upstream unreachable.\n");
    }
    upstream.destroy();
  });
});

/* -------------------------------------------------------------------------- */
/* Is our egress being read on the way out?                                    */
/* -------------------------------------------------------------------------- */

/**
 * ============================================================================
 * THIS IS WHY THE BROWSERS GET SO MANY CAPTCHAS, AND IT IS NOT IN THIS REPO.
 * ============================================================================
 *
 * This process tunnels CONNECT without decrypting it, and the header above says
 * so — but that only promises WE do not read it. Something on the host may, and
 * on this host something does: Norton Web/Mail Shield terminates every outbound
 * TLS connection and re-signs it. `/certs/interception-ca.crt` is that root, and
 * the reason every browser installs it at startup is that pages would not load
 * otherwise.
 *
 * The cost lands on the player rather than on us. Google never sees Chromium's
 * TLS handshake — it sees a middlebox's, with a completely different cipher
 * order, extension set and ALPN — while the User-Agent inside still claims to
 * be Chrome. A client whose fingerprint and self-description disagree is one of
 * the strongest bot signals there is, and six browsers sharing that one
 * middlebox and one address, each starting from a wiped and therefore
 * cookie-less profile, is close to the textbook description of a scraping farm.
 * Hence the "unusual traffic" interstitial, over and over.
 *
 * NOTHING IN THIS CODEBASE CAN FIX THAT. The interception happens above us, so
 * the honest thing is to detect it and say so out loud rather than let it look
 * like the browser being flaky. The fix is on the host: exclude Docker's
 * outbound traffic from Norton's encrypted-connection scanning.
 *
 * The check deliberately trusts ONLY the public bundle. NODE_EXTRA_CA_CERTS
 * adds the interception root to this process's own trust store, which is
 * exactly what makes the interception invisible everywhere else.
 */
const CANARY_HOST = process.env.BROWSER_TLS_CANARY ?? "www.google.com";

function rootIssuerOf(certificate) {
  let node = certificate;
  const seen = new Set();

  while (node?.issuerCertificate && !seen.has(node.fingerprint256)) {
    seen.add(node.fingerprint256);
    if (node.issuerCertificate === node) break;
    node = node.issuerCertificate;
  }

  return node?.issuer?.CN ?? node?.issuer?.O ?? "unknown";
}

/**
 * The CA file every browser installs into its own trust store at startup, and
 * again every time it's emptied. See browser/trust-ca.sh.
 */
const BROWSER_CA_PATH = process.env.BROWSER_CA_PATH ?? "/certs/interception-ca.crt";

/**
 * One TLS handshake to the canary, trusting exactly the given roots.
 *
 * `rejectUnauthorized: false` because we want the VERDICT rather than a thrown
 * error — a failing canary must never stop the proxy from serving.
 */
function handshake(ca) {
  return new Promise((resolve) => {
    const socket = tlsConnect(
      {
        host: CANARY_HOST,
        port: 443,
        servername: CANARY_HOST,
        ca,
        rejectUnauthorized: false,
        timeout: 8_000,
      },
      () => {
        const verdict = {
          reachable: true,
          authorized: socket.authorized,
          issuer: rootIssuerOf(socket.getPeerCertificate(true)),
        };
        socket.destroy();
        resolve(verdict);
      },
    );

    socket.on("timeout", () => socket.destroy(new Error("timeout")));
    socket.on("error", () => resolve({ reachable: false, authorized: false, issuer: null }));
  });
}

/**
 * ============================================================================
 * TWO QUESTIONS, AND THE SECOND ONE IS THE ONE THAT BREAKS BROWSERS.
 * ============================================================================
 *
 *  1. Is our egress intercepted? Trust only the public bundle: if that fails,
 *     something is re-signing our traffic. Costs CAPTCHAs — see above.
 *
 *  2. Does the CA we hand the browsers actually match what is doing the
 *     re-signing? Trust only that one file: if THAT fails, every browser in the
 *     pool installs a root that cannot verify anything it is served, and every
 *     https page inside every container fails with a certificate error.
 *
 * The second one is not hypothetical. Norton regenerates its root on reinstall,
 * and the copy in `certs/` went stale while nothing anywhere noticed — the
 * subject line still read "Norton Web/Mail Shield Root", so it looked right in
 * every place a human would check. Only the serial differed. Comparing names is
 * what let it sit; verifying a real handshake is what catches it.
 */
async function checkEgress() {
  const publicTrust = await handshake(rootCertificates);
  if (!publicTrust.reachable) return { reachable: false };

  let browserCa = null;
  try {
    browserCa = readFileSync(BROWSER_CA_PATH);
  } catch {
    // No file mounted. Only a problem if we are being intercepted, which the
    // caller decides.
  }

  const browserTrust = browserCa ? await handshake([browserCa]) : null;

  return {
    reachable: true,
    intercepted: !publicTrust.authorized,
    issuer: publicTrust.issuer,
    caPresent: Boolean(browserCa),
    caVerifies: browserTrust ? browserTrust.authorized : false,
  };
}

async function reportInterception() {
  const state = await checkEgress();

  if (!state.reachable) {
    console.warn(`[proxy] TLS canary could not reach ${CANARY_HOST} — egress may be down`);
    return;
  }

  if (!state.intercepted) {
    console.log(`[proxy] egress TLS is end-to-end (${CANARY_HOST} chains to ${state.issuer})`);
    return;
  }

  // Intercepted AND the browsers' CA verifies it. This is the working state on
  // this host: it costs CAPTCHAs, but pages load.
  if (state.caVerifies) {
    console.warn(
      `[proxy] egress TLS is intercepted by ${state.issuer} — expect CAPTCHAs. ` +
        "Exclude Docker's outbound traffic from the host's TLS scanning to stop them.",
    );
    return;
  }

  for (const line of [
    "",
    "  ============================================================",
    "  EVERY BROWSER WILL SHOW A CERTIFICATE ERROR ON EVERY PAGE.",
    "  ============================================================",
    `  Egress is intercepted and re-signed by: ${state.issuer}`,
    state.caPresent
      ? `  ${BROWSER_CA_PATH} does NOT verify that chain.`
      : `  ${BROWSER_CA_PATH} is missing entirely.`,
    "",
    "  Every browser installs that file as a trusted root at startup, so",
    "  right now they trust a root that signs nothing they are served.",
    "  The interceptor regenerates its root on reinstall; the copy in",
    "  certs/ keeps the same subject name, so only the serial changes.",
    "",
    "  Fix: export the CURRENT root from the host's trust store over",
    "  certs/interception-ca.crt, then restart the browser containers.",
    "",
  ]) {
    console.warn(line);
  }
}

// Hourly as well as at boot, so an exclusion added on the host shows up here as
// resolved instead of being something somebody has to remember they fixed.
setInterval(() => void reportInterception(), 60 * 60 * 1000).unref?.();

server.on("clientError", (_error, socket) => {
  if (socket.writable) socket.end("HTTP/1.1 400 Bad Request\r\n\r\n");
});

server.setTimeout(CONNECT_TIMEOUT_MS);

server.listen(PORT, HOST, () => {
  void mapMembers();
  console.log(`[proxy] listening on ${HOST}:${PORT}`);
  console.log("[proxy] the browser has no other route out");
  if (!LOG_URL) console.warn("[proxy] BROWSER_LOG_URL unset — the watchdog is NOT recording");
  void reportInterception();
});

for (const signal of ["SIGTERM", "SIGINT"]) {
  process.on(signal, async () => {
    await flush();
    server.close(() => process.exit(0));
  });
}
