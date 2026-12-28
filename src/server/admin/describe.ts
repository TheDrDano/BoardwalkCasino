import "server-only";

import { GAMES_BY_KEY } from "@/lib/games";
import type { AuditEntry } from "@/server/admin/queries";

/** Turns a log row into a sentence that follows the operator's name. */
export function describe(entry: AuditEntry): string {
  const meta = (entry.meta ?? {}) as Record<string, string | number | null | undefined>;
  const who = entry.about ?? meta.username ?? "a deleted account";
  const game = GAMES_BY_KEY[entry.targetId ?? ""]?.name ?? entry.targetId;
  const n = (value: unknown) => Number(value ?? 0).toLocaleString("en-US");
  const why = meta.reason || meta.note ? ` (${meta.reason || meta.note})` : "";

  switch (entry.action) {
    case "chips.grant":
      return `gave ${who} ${n(meta.credits)} tokens${why}`;
    case "chips.remove":
      return `took ${n(Math.abs(Number(meta.credits)))} tokens from ${who}${why}`;
    case "user.ban":
      return `banned ${who}${why}`;
    case "user.ban_and_block":
      return `banned ${who} and blocked their email address${why}`;
    case "user.unban":
      return `lifted the ban on ${who}`;
    case "user.mute":
      return `muted ${who} for ${n(meta.minutes)} minutes`;
    case "user.unmute":
      return `let ${who} chat again`;
    case "user.tableBan":
      return `barred ${who} from the live tables${why}`;
    case "user.tableUnban":
      return `let ${who} back at the live tables`;
    case "browser.ban":
      return `barred ${who} from the browsers${why}`;
    case "browser.unban":
      return `let ${who} rent browsers again`;
    case "user.role":
      return `changed ${who} from ${meta.from} to ${meta.to}`;
    case "level.set":
      return `set ${who} to level ${meta.to}`;
    case "level.clear":
      return `put ${who} back on the level they earned`;
    case "account.username":
      return `changed their username from ${meta.from} to ${meta.to}`;
    case "account.delete":
      return String(meta.self) === "true"
        ? "deleted their own account"
        : `deleted the account ${meta.username}`;
    case "chat.delete":
      return meta.message ? `deleted a message by ${who}: “${meta.message}”` : "deleted a chat message";
    case "game.open":
      return `opened ${game}`;
    case "game.close":
      return `closed ${game}`;
    case "game.update":
      return `set ${game} to bets of ${n(meta.minBet)} to ${n(meta.maxBet)}, edge ${Number(meta.houseEdgeBp) / 100}%`;
    case "browser.pause":
      return "switched the browsers off";
    case "browser.resume":
      return "switched the browsers on";
    case "browser.session.revoke":
      return `closed the browser of ${who}`;
    case "browser.clear":
      return `deleted the saved browser of ${who}`;
    case "browser.block.add":
      return `blocked “${entry.targetId}” in the browsers${why}`;
    case "browser.block.remove":
      return `unblocked “${entry.targetId}” in the browsers`;
    case "email.block":
      return `blocked ${entry.targetId} from signing up${why}`;
    case "email.unblock":
      return `unblocked ${entry.targetId}`;
    case "email.send":
      return `emailed ${meta.audience === "all" ? "everyone" : who}: “${meta.subject}” (${n(meta.sent)} sent)`;
    default:
      return `${entry.action} ${entry.targetId ?? ""}`.trim();
  }
}
