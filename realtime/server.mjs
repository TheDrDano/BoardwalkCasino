import { createServer } from "node:http";

import { WebSocketServer } from "ws";

import * as bj from "./blackjack.mjs";
import * as crash from "./crash.mjs";
import { pingDb, sql } from "./db.mjs";
import * as holdem from "./holdem.mjs";
import * as hub from "./hub.mjs";
import * as roulette from "./roulette.mjs";
import * as sweepstakes from "./sweepstakes.mjs";
import * as chat from "./chat.mjs";

/**
 * The realtime service.
 *
 * Runs the four live games and the social layer. Plain Node, no build step —
 * see realtime/db.mjs for why this is a second process rather than a custom
 * server wrapped around Next.
 *
 * Caddy routes `/ws` here and everything else to casino-www:3030.
 */

const PORT = Number(process.env.REALTIME_PORT ?? 3031);
const HOST = process.env.REALTIME_HOST ?? "0.0.0.0";
const startedAt = Date.now();

/* -------------------------------------------------------------------------- */
/* HTTP — health only                                                          */
/* -------------------------------------------------------------------------- */

const json = (res, status, body) => {
  const payload = JSON.stringify(body);
  res.writeHead(status, {
    "Content-Type": "application/json",
    "Cache-Control": "no-store",
    "Content-Length": Buffer.byteLength(payload),
  });
  res.end(payload);
};

const server = createServer(async (req, res) => {
  const url = new URL(req.url ?? "/", `http://${req.headers.host ?? "localhost"}`);

  /**
   * LIVENESS. Touches nothing.
   *
   * The estate's rule, from Docs/ARCHITECTURE.md: probe liveness, never
   * readiness. A health check that queried Postgres would restart this
   * container during a database blip — killing the running Crash round and
   * every seated poker hand at exactly the moment the service was successfully
   * carrying on without its database.
   */
  if (url.pathname === "/health") {
    json(res, 200, {
      status: "ok",
      service: "casino-realtime",
      uptimeSeconds: Math.floor((Date.now() - startedAt) / 1000),
      time: new Date().toISOString(),
    });
    return;
  }

  /** READINESS. Touches Postgres. For deploy gates and dashboards, never for the healthcheck. */
  if (url.pathname === "/health/ready") {
    try {
      const latency = await pingDb();
      json(res, 200, { status: "ready", database: { ok: true, latencyMs: latency } });
    } catch (error) {
      json(res, 503, { status: "degraded", database: { ok: false, error: String(error) } });
    }
    return;
  }

  /** What the operator panel's live view reads. */
  if (url.pathname === "/health/detailed") {
    json(res, 200, {
      status: "ok",
      service: "casino-realtime",
      uptimeSeconds: Math.floor((Date.now() - startedAt) / 1000),
      connections: hub.stats(),
      crash: crash.debugState(),
      holdem: holdem.stats(),
      blackjack: bj.stats(),
      sweepstakes: sweepstakes.stats(),
      memoryMb: Math.round(process.memoryUsage().rss / 1024 / 1024),
      time: new Date().toISOString(),
    });
    return;
  }

  json(res, 404, { error: "not found" });
});

/* -------------------------------------------------------------------------- */
/* WebSocket                                                                   */
/* -------------------------------------------------------------------------- */

// `noServer` so the upgrade can be authenticated BEFORE the socket is accepted.
// Accepting first and closing on a bad session would leave a window in which an
// unauthenticated socket is attached to the hub.
const wss = new WebSocketServer({ noServer: true });

server.on("upgrade", async (request, socket, head) => {
  const url = new URL(request.url ?? "/", `http://${request.headers.host ?? "localhost"}`);

  if (url.pathname !== "/ws") {
    socket.destroy();
    return;
  }

  let user;
  try {
    user = await hub.authenticate(request);
  } catch (error) {
    console.error("[ws] auth failed", error);
    socket.write("HTTP/1.1 500 Internal Server Error\r\n\r\n");
    socket.destroy();
    return;
  }

  if (!user) {
    // Signed out, expired, or banned. The client shows a "sign in to play live"
    // state rather than retrying forever.
    socket.write("HTTP/1.1 401 Unauthorized\r\n\r\n");
    socket.destroy();
    return;
  }

  wss.handleUpgrade(request, socket, head, (ws) => {
    wss.emit("connection", ws, request, user);
  });
});

wss.on("connection", (ws, _request, user) => {
  const clientId = hub.addClient(ws, user);

  // Everyone lands in the lobby channel: chat and the bet ticker are on every
  // page.
  hub.subscribe(clientId, "lobby");

  hub.send(clientId, {
    t: "hello",
    user: {
      id: user.id,
      username: user.displayName,
      role: user.role,
      avatarHue: user.avatarHue,
      balance: user.balance,
    },
    online: hub.onlineCount(),
    chat: [],
    feed: hub.recentFeed(),
    tables: { holdem: holdem.listTables(), blackjack: bj.listTables() },
  });

  sweepstakes
    .openDraws()
    .then((draws) => hub.send(clientId, { t: "sweepstakes:open", draws }))
    .catch(() => {});

  // Room subscriptions live in this process's memory, so a reconnect has to
  // rebuild them before any history is sent — otherwise the client is handed a
  // room list it is not actually listening to.
  chat
    .restoreSubscriptions(clientId, user)
    .then(() => chat.sendRooms(clientId, user))
    .catch((error) => console.error("[chat] restore failed", error));

  chat
    .sendHistory(clientId, user, "lobby")
    .catch((error) => console.error("[chat] lobby history failed", error));
  hub.broadcast("lobby", { t: "presence", online: hub.onlineCount() });

  ws.isAlive = true;
  ws.on("pong", () => {
    ws.isAlive = true;
  });

  ws.on("message", (raw) => {
    let message;
    try {
      // A 64KB ceiling: nothing in this protocol is large, and the only reason
      // to send more is to make the server allocate it.
      if (raw.length > 65_536) return;
      message = JSON.parse(raw.toString());
    } catch {
      return;
    }

    handle(clientId, user, message).catch((error) => {
      console.error("[ws] handler failed", message?.t, error);
      hub.send(clientId, { t: "error", message: "Something went wrong." });
    });
  });

  ws.on("close", () => {
    hub.removeClient(clientId);
    hub.broadcast("lobby", { t: "presence", online: hub.onlineCount() });
  });

  ws.on("error", () => {
    hub.removeClient(clientId);
  });
});

/**
 * Drops connections that have stopped answering.
 *
 * A browser tab closed by killing the process, or a laptop that slept, leaves a
 * socket that looks open forever. Without this the presence count only ever
 * goes up, and Hold'em keeps a seat waiting on a player who is not there.
 */
const heartbeat = setInterval(() => {
  for (const ws of wss.clients) {
    if (!ws.isAlive) {
      ws.terminate();
      continue;
    }
    ws.isAlive = false;
    ws.ping();
  }
}, 30_000);

/* -------------------------------------------------------------------------- */
/* Message routing                                                             */
/* -------------------------------------------------------------------------- */

/** Messages that depend on the player's level, bans or mute, which can have changed. */
const NEEDS_FRESH_USER = new Set([
  "chat",
  "crash:bet",
  "roulette:bet",
  "holdem:sit",
  "holdem:create",
  "bj:sit",
]);

/**
 * Whether an operator has closed this game. Players who are sitting down already may play on;
 * nobody new gets a seat.
 */
async function isClosed(clientId, key) {
  const [config] = await sql`select enabled from game_configs where key = ${key}`;
  if (config?.enabled) return false;
  hub.send(clientId, { t: "error", message: "This game is closed right now." });
  return true;
}

async function handle(clientId, user, message) {
  if (NEEDS_FRESH_USER.has(message.t) && !(await hub.refreshUser(user))) return;

  switch (message.t) {
    /* --------------------------------------------------------------- rooms */
    case "sub": {
      const channel = String(message.channel ?? "");
      // An allowlist, not a free-form subscribe. Without it a client could join
      // any channel string it invented — including another player's private
      // one, if one is ever added.
      if (!isValidChannel(channel)) return;
      hub.subscribe(clientId, channel);

      if (channel === "crash") hub.send(clientId, crash.snapshot());
      if (channel === "roulette") hub.send(clientId, roulette.snapshot(user.id));
      if (channel.startsWith("holdem:")) {
        const view = holdem.viewFor(channel.slice(7), user.id);
        if (view) hub.send(clientId, view);
      }
      if (channel.startsWith("bj:")) {
        const table = bj.getTable(channel.slice(3));
        if (table) hub.send(clientId, table.view());
      }
      return;
    }

    case "unsub":
      hub.unsubscribe(clientId, String(message.channel ?? ""));
      return;

    case "ping":
      hub.send(clientId, { t: "pong" });
      return;

    /* ---------------------------------------------------------------- chat */
    case "chat":
      // `room` is untrusted — chat.mjs re-derives whether this client may
      // post there rather than trusting that it asked.
      await chat.post(clientId, user, message.room ?? "lobby", message.body);
      return;

    case "chat:history":
      await chat.sendHistory(clientId, user, message.room ?? "lobby");
      return;

    case "chat:rooms":
      await chat.sendRooms(clientId, user);
      return;

    case "chat:create":
      await chat.create(clientId, user, {
        name: message.name,
        visibility: message.visibility,
        password: message.password,
      });
      return;

    case "chat:join":
      await chat.join(clientId, user, { slug: message.slug, password: message.password });
      return;

    case "chat:leave":
      await chat.leave(clientId, user, message.slug);
      return;

    case "chat:invite":
      await chat.invite(clientId, user, { slug: message.slug, username: message.username });
      return;

    /* --------------------------------------------------------------- crash */
    case "crash:bet":
      await crash.placeBet(clientId, user, {
        stake: message.stake,
        autoCashout: message.autoCashout,
      });
      return;

    case "crash:cashout":
      await crash.cashOut(user.id);
      return;

    /* ------------------------------------------------------------ roulette */
    case "roulette:bet":
      await roulette.placeBets(clientId, user, message.bets);
      return;

    /* -------------------------------------------------------------- holdem */
    case "holdem:sit": {
      if (await isClosed(clientId, "holdem")) return;
      const table = holdem.getTable(String(message.tableId));
      if (table) {
        await table.sit(clientId, user, Number(message.seat), message.buyIn);
      }
      return;
    }

    case "holdem:stand": {
      const table = holdem.getTable(String(message.tableId));
      if (table) await table.stand(user.id);
      return;
    }

    case "holdem:action": {
      const table = holdem.getTable(String(message.tableId));
      if (table) table.act(user.id, message);
      return;
    }

    case "holdem:tables":
      hub.send(clientId, { t: "holdem:tables", tables: holdem.listTables() });
      return;

    case "holdem:create": {
      if (await isClosed(clientId, "holdem")) return;
      const result = await holdem.createTable(user, message);
      if (!result.ok) {
        hub.send(clientId, { t: "error", message: result.error });
        return;
      }
      // Tell the creator which table to open, then refresh everyone's lobby so
      // a new table appears without a reload.
      hub.send(clientId, { t: "holdem:created", tableId: result.tableId });
      hub.broadcast("lobby", { t: "holdem:tables", tables: holdem.listTables() });
      return;
    }

    case "holdem:close": {
      const result = await holdem.closeTable(user, message.tableId);
      if (!result.ok) {
        hub.send(clientId, { t: "error", message: result.error });
        return;
      }
      hub.broadcast("lobby", { t: "holdem:tables", tables: holdem.listTables() });
      return;
    }

    /* ----------------------------------------------------------- blackjack */
    case "bj:sit": {
      if (await isClosed(clientId, "live-blackjack")) return;
      const table = bj.getTable(String(message.tableId));
      if (table) table.sit(clientId, user, Number(message.seat));
      return;
    }

    case "bj:stand": {
      const table = bj.getTable(String(message.tableId));
      if (table) await table.leave(user.id);
      return;
    }

    case "bj:bet": {
      const table = bj.getTable(String(message.tableId));
      if (table) await table.placeBet(clientId, user, message.stake);
      return;
    }

    case "bj:insurance": {
      const table = bj.getTable(String(message.tableId));
      if (table) await table.takeInsurance(clientId, user, Boolean(message.take));
      return;
    }

    case "bj:action": {
      const table = bj.getTable(String(message.tableId));
      if (table) await table.act(clientId, user, message);
      return;
    }

    case "bj:tables":
      hub.send(clientId, { t: "bj:tables", tables: bj.listTables() });
      return;

    default:
      return;
  }
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function isValidChannel(channel) {
  if (channel === "lobby" || channel === "crash" || channel === "roulette") return true;
  if (channel.startsWith("holdem:")) return UUID.test(channel.slice(7));
  if (channel.startsWith("bj:")) return UUID.test(channel.slice(3));
  return false;
}

/* -------------------------------------------------------------------------- */
/* Boot                                                                        */
/* -------------------------------------------------------------------------- */

async function main() {
  // Hold'em and live blackjack build a different payload per recipient, so they
  // need to walk a channel's subscribers rather than broadcast to it.
  holdem.wire({ subscribersOf: hub.subscribersOf, getClient: hub.getClient });
  bj.wire({ subscribersOf: hub.subscribersOf, getClient: hub.getClient });

  hub.whenGone((userId) => {
    holdem.leaveAll(userId);
    bj.leaveAll(userId);
  });

  await hub.primeFeed();

  // Bans and deletions are decided in the web app, which has no way to reach
  // in here — see the comment on the sweeper.
  hub.startRevocationSweeper();

  // Each loop is started independently and a failure in one does not stop the
  // others: a broken poker table should not take Crash down with it.
  const boots = [
    ["crash", crash.start],
    ["roulette", roulette.start],
    ["holdem", holdem.start],
    ["blackjack", bj.start],
    ["sweepstakes", sweepstakes.start],
  ];

  for (const [name, boot] of boots) {
    try {
      await boot();
    } catch (error) {
      console.error(`[realtime] ${name} failed to start`, error);
    }
  }

  server.listen(PORT, HOST, () => {
    console.log(`[realtime] listening on ${HOST}:${PORT}`);
  });
}

/* ------------------------------------------------------------------ shutdown */

let shuttingDown = false;

async function shutdown(signal) {
  if (shuttingDown) return;
  shuttingDown = true;
  console.log(`[realtime] ${signal} — shutting down`);

  clearInterval(heartbeat);
  crash.stop();
  roulette.stop();
  holdem.stop();
  bj.stop();
  sweepstakes.stop();

  // Tell clients why they are about to be disconnected, so the UI can show
  // "reconnecting" rather than "connection lost".
  for (const ws of wss.clients) {
    try {
      ws.send(JSON.stringify({ t: "shutdown" }));
      ws.close(1012, "restarting");
    } catch {
      /* already gone */
    }
  }

  server.close();
  await sql.end({ timeout: 5 }).catch(() => {});
  process.exit(0);
}

process.on("SIGTERM", () => void shutdown("SIGTERM"));
process.on("SIGINT", () => void shutdown("SIGINT"));

main().catch((error) => {
  console.error("[realtime] fatal", error);
  process.exit(1);
});
