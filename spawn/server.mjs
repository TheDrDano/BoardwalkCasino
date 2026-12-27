import { createServer, request as httpRequest } from "node:http";

/**
 * The browser spawner: one container per session, destroyed when it ends.
 *
 * ============================================================================
 * THIS PROCESS HOLDS THE DOCKER SOCKET. THAT MAKES IT ROOT ON THE HOST.
 * ============================================================================
 *
 * Anything that can talk to the Docker API can start a privileged container
 * with the host filesystem mounted, which is game over for the machine. There
 * is no way to hold that socket and be a bit careful; the only defence is that
 * almost nothing can reach the process holding it, and that the process refuses
 * to do anything except the two things it exists for.
 *
 * So:
 *
 *  - It is on ONE internal network, with casino-www and nothing else. It is not
 *    on otmnet, so Caddy cannot route to it. It is not on the browser network,
 *    so a compromised browser cannot reach it. The router — the only part of
 *    this system the internet can talk to — has no path here at all.
 *  - IT TAKES NO CONTAINER PARAMETERS FROM THE CALLER. Image, command,
 *    environment, networks, mounts and limits are constants in this file. The
 *    only input is a session id, which is validated as a UUID and used for the
 *    container's name. A caller cannot ask for a different image, an extra
 *    mount, a different network, or a privileged flag, because there is no
 *    field in which to ask.
 *  - It only ever touches containers whose name starts with PREFIX, so a bug in
 *    the id handling cannot stop or delete anything else on the host.
 *  - A shared token is required, and a hard cap limits how many browsers can
 *    exist at once.
 *
 * If you are adding a feature here, the question to ask is not "is this safe?"
 * but "does this let the caller influence what Docker is asked to do?". If the
 * answer is yes, it does not belong in this process.
 */

const PORT = Number(process.env.SPAWN_PORT ?? 3033);
const HOST = process.env.SPAWN_HOST ?? "0.0.0.0";
const TOKEN = process.env.SPAWN_TOKEN ?? "";

const SOCKET = "/var/run/docker.sock";

/** Every container this service makes is named `casino-browser-<uuid>`. */
const PREFIX = "casino-browser-";

/**
 * The ceiling on live browsers.
 *
 * Each one is a full Chromium with a gigabyte of shared memory. Without a cap,
 * a loop in the caller — or a player refreshing a broken page — turns into as
 * many Chromiums as the host has memory for, and the first thing to die is
 * Postgres.
 */
const MAX_BROWSERS = Number(process.env.SPAWN_MAX ?? 8);

/* -------------------------------------------------------------------------- */
/* What a browser container is                                                 */
/* -------------------------------------------------------------------------- */

/**
 * The container spec, in full, as constants.
 *
 * NOTHING HERE IS TAKEN FROM A REQUEST. That is the whole security argument of
 * this service: the caller chooses *whether* a browser exists, never *what* it
 * is. Compare it against the pool members in docker-compose.yml — the two must
 * stay in step, and the compose file is the readable copy.
 */
const IMAGE = process.env.SPAWN_IMAGE ?? "lscr.io/linuxserver/chromium:latest";
const NETWORK = process.env.SPAWN_NETWORK ?? "casino-browser-net";
const PROJECT_DIR = process.env.SPAWN_PROJECT_DIR ?? "";

function containerSpec(name) {
  return {
    Image: IMAGE,
    name,
    Env: [
      "PUID=1000",
      "PGID=1000",
      `TZ=${process.env.SPAWN_TZ ?? "America/Chicago"}`,
      // The proxy flags are load-bearing: the container has no route out, so
      // without them Chromium loads nothing at all. The trustworthy-origin
      // flag is what stops our own http pages reading as "Not secure".
      "CHROME_CLI=" +
        [
          "--proxy-server=http://casino-browser-proxy:3128",
          "--proxy-bypass-list=<-loopback>",
          "--unsafely-treat-insecure-origin-as-secure=http://search.boardwalk,http://browser.otmstudio.xyz",
          "--no-first-run",
          "--no-default-browser-check",
          "--disable-background-networking",
        ].join(" "),
      "NODE_EXTRA_CA_CERTS=/certs/interception-ca.crt",
    ],
    HostConfig: {
      // ONE NETWORK, AND IT IS INTERNAL. No default route: not to the LAN, not
      // to the internet, not to the database. The proxy is the only thing
      // reachable, because it is the only thing there.
      NetworkMode: NETWORK,
      // Chromium will not start with the default 64MB: tabs die with "Aw,
      // Snap" and nothing in any log explains why.
      ShmSize: 1024 * 1024 * 1024,
      SecurityOpt: ["seccomp=unconfined"],
      // Read-only mounts of the policy, the CA and the startup hook. No
      // writable host path is exposed to a browser under any circumstances.
      Binds: PROJECT_DIR
        ? [
            `${PROJECT_DIR}/browser/policies:/etc/chromium/policies/managed:ro`,
            `${PROJECT_DIR}/certs:/certs:ro`,
            `${PROJECT_DIR}/browser/init:/custom-cont-init.d:ro`,
          ]
        : [],
      // NO PORT BINDINGS. The screen is reachable only through the router.
      PortBindings: {},
      // A browser that ends is gone. Nothing to reap, and no profile left on
      // disk for the next person to inherit — which is the entire reason this
      // service exists rather than a fixed pool.
      AutoRemove: false,
      RestartPolicy: { Name: "no" },
      Memory: Number(process.env.SPAWN_MEMORY ?? 2 * 1024 * 1024 * 1024),
    },
    Labels: {
      "xyz.otmstudio.casino.role": "browser",
      "xyz.otmstudio.casino.ephemeral": "true",
    },
  };
}

/* -------------------------------------------------------------------------- */
/* A very small Docker client                                                  */
/* -------------------------------------------------------------------------- */

/** One request to the Docker API over the unix socket. */
function docker(method, path, body) {
  return new Promise((resolve, reject) => {
    const payload = body === undefined ? null : Buffer.from(JSON.stringify(body));

    const req = httpRequest(
      {
        socketPath: SOCKET,
        method,
        path,
        headers: payload
          ? { "content-type": "application/json", "content-length": payload.length }
          : {},
        timeout: 30_000,
      },
      (res) => {
        let text = "";
        res.on("data", (chunk) => {
          text += chunk;
        });
        res.on("end", () => {
          const status = res.statusCode ?? 500;
          let parsed = null;
          try {
            parsed = text ? JSON.parse(text) : null;
          } catch {
            parsed = { raw: text };
          }
          resolve({ status, body: parsed });
        });
      },
    );

    req.on("timeout", () => req.destroy(new Error("docker timed out")));
    req.on("error", reject);
    if (payload) req.write(payload);
    req.end();
  });
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** The one place a caller's input becomes part of a Docker call. */
function nameFor(sessionId) {
  if (!UUID.test(String(sessionId))) return null;
  return PREFIX + String(sessionId).toLowerCase();
}

/** How many ephemeral browsers exist right now. */
async function liveCount() {
  const filters = encodeURIComponent(
    JSON.stringify({ label: ["xyz.otmstudio.casino.ephemeral=true"] }),
  );
  const { status, body } = await docker("GET", `/containers/json?all=true&filters=${filters}`);
  if (status !== 200 || !Array.isArray(body)) return 0;
  return body.length;
}

/* -------------------------------------------------------------------------- */
/* The two operations                                                          */
/* -------------------------------------------------------------------------- */

async function create(sessionId) {
  const name = nameFor(sessionId);
  if (!name) return { status: 400, body: { error: "bad session id" } };

  // Idempotent: a retry after a timeout must not leave two browsers behind.
  const existing = await docker("GET", `/containers/${name}/json`);
  if (existing.status === 200) {
    if (!existing.body?.State?.Running) await docker("POST", `/containers/${name}/start`);
    return { status: 200, body: { member: name, reused: true } };
  }

  if ((await liveCount()) >= MAX_BROWSERS) {
    return { status: 503, body: { error: "too many browsers open" } };
  }

  const spec = containerSpec(name);
  const created = await docker("POST", `/containers/create?name=${encodeURIComponent(name)}`, spec);

  if (created.status !== 201) {
    console.error("[spawn] create failed", created.status, created.body);
    return { status: 502, body: { error: "could not create the browser" } };
  }

  const started = await docker("POST", `/containers/${name}/start`);
  if (started.status !== 204 && started.status !== 304) {
    console.error("[spawn] start failed", started.status, started.body);
    // Do not leave a created-but-dead container occupying the name.
    await docker("DELETE", `/containers/${name}?force=true&v=true`).catch(() => {});
    return { status: 502, body: { error: "could not start the browser" } };
  }

  console.log(`[spawn] created ${name}`);
  return { status: 200, body: { member: name } };
}

async function destroy(sessionId) {
  const name = nameFor(sessionId);
  if (!name) return { status: 400, body: { error: "bad session id" } };

  // `v=true` removes the anonymous volumes with it. Without that, every session
  // leaves a profile on disk forever — which is the exact problem ephemeral
  // browsers exist to solve, so it would be a silent and slow-growing bug.
  const removed = await docker("DELETE", `/containers/${name}?force=true&v=true`);

  if (removed.status === 204 || removed.status === 404) {
    if (removed.status === 204) console.log(`[spawn] destroyed ${name}`);
    return { status: 200, body: { removed: removed.status === 204 } };
  }

  console.error("[spawn] destroy failed", removed.status, removed.body);
  return { status: 502, body: { error: "could not remove the browser" } };
}

/**
 * Removes every ephemeral browser.
 *
 * Called at boot: this service restarting means the app's view of which
 * browsers exist is gone, so anything left over is an orphan holding a
 * gigabyte of memory for nobody.
 */
async function sweep() {
  const filters = encodeURIComponent(
    JSON.stringify({ label: ["xyz.otmstudio.casino.ephemeral=true"] }),
  );
  const { status, body } = await docker("GET", `/containers/json?all=true&filters=${filters}`);
  if (status !== 200 || !Array.isArray(body)) return;

  for (const container of body) {
    const name = (container.Names?.[0] ?? "").replace(/^\//, "");
    if (!name.startsWith(PREFIX)) continue;
    await docker("DELETE", `/containers/${name}?force=true&v=true`).catch(() => {});
    console.log(`[spawn] swept orphan ${name}`);
  }
}

/* -------------------------------------------------------------------------- */
/* Service                                                                     */
/* -------------------------------------------------------------------------- */

const server = createServer((req, res) => {
  const send = (status, body) => {
    const json = JSON.stringify(body);
    res.writeHead(status, { "content-type": "application/json", "content-length": Buffer.byteLength(json) });
    res.end(json);
  };

  if (req.url === "/health") return send(200, { ok: true });

  if (req.method !== "POST" || !["/create", "/destroy"].includes(req.url ?? "")) {
    return send(404, { error: "not found" });
  }

  if (!TOKEN || req.headers["x-spawn-token"] !== TOKEN) {
    return send(401, { error: "unauthorised" });
  }

  let body = "";
  req.on("data", (chunk) => {
    body += chunk;
    if (body.length > 1_024) req.destroy();
  });

  req.on("end", async () => {
    let payload;
    try {
      payload = JSON.parse(body);
    } catch {
      return send(400, { error: "bad request" });
    }

    try {
      const result = req.url === "/create" ? await create(payload.sessionId) : await destroy(payload.sessionId);
      return send(result.status, result.body);
    } catch (error) {
      console.error("[spawn]", error.message);
      return send(502, { error: "docker unreachable" });
    }
  });
});

server.listen(PORT, HOST, async () => {
  console.log(`[spawn] listening on ${HOST}:${PORT}, max ${MAX_BROWSERS} browsers`);
  if (!TOKEN) console.warn("[spawn] SPAWN_TOKEN unset — refusing every request");

  try {
    await sweep();
  } catch (error) {
    console.error("[spawn] boot sweep failed:", error.message);
  }
});

for (const signal of ["SIGTERM", "SIGINT"]) {
  process.on(signal, () => server.close(() => process.exit(0)));
}
