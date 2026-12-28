"use server";

import { eq, sql } from "drizzle-orm";

import { db } from "@/db";
import { users } from "@/db/schema";
import { operatorAction, record, Refused, target, targetBelow, text } from "@/server/admin/action";
import { clearSavedBrowser } from "@/server/saved-browsers";
import { closeBrowsersOf } from "@/server/admin/close-browsers";
import { deleteAvatar } from "@/server/avatars";
import { blockEmail } from "@/server/email-block";
import { adjust } from "@/server/wallet";

const tokens = (amount: number) => `${amount.toLocaleString("en-US")} tokens`;

/** Gives or takes tokens. Taking more than someone has leaves them at zero. */
export const adjustTokens = operatorAction("admin", async (actor, form) => {
  const player = await target(form);
  const amount = Number(text(form, "amount"));
  if (!Number.isSafeInteger(amount) || amount < 1 || amount > 1_000_000_000) {
    throw new Refused("Enter a whole number of tokens, 1 or more.");
  }

  const taking = form.get("direction") === "take";
  const note = text(form, "note");
  const balance = await adjust(
    player.id,
    taking ? -amount : amount,
    actor.id,
    note || "Operator adjustment",
  );
  const moved = taking ? Math.min(amount, player.balance) : amount;

  await record(actor, taking ? "chips.remove" : "chips.grant", { type: "user", id: player.id }, {
    credits: taking ? -moved : moved,
    note,
    balanceAfter: balance,
  });

  return `${taking ? "Took" : "Gave"} ${tokens(moved)}. ${player.displayName} now has ${tokens(balance)}.`;
});

export const muteUser = operatorAction("mod", async (actor, form) => {
  const player = await targetBelow(actor, form);
  const minutes = Number(text(form, "minutes"));
  if (!Number.isInteger(minutes) || minutes < 0 || minutes > 60 * 24 * 365) {
    throw new Refused("Pick how long to mute them.");
  }

  const until = minutes > 0 ? new Date(Date.now() + minutes * 60_000) : null;
  await db.update(users).set({ mutedUntil: until }).where(eq(users.id, player.id));
  await record(actor, until ? "user.mute" : "user.unmute", { type: "user", id: player.id }, { minutes });

  return until ? `${player.displayName} can't chat for now.` : `${player.displayName} can chat again.`;
});

/** Bars someone from the live tables. The solo games stay open to them. */
export const setTableBan = operatorAction("mod", async (actor, form) => {
  const player = await targetBelow(actor, form);
  const banned = form.get("banned") === "true";
  const reason = text(form, "reason");

  await db
    .update(users)
    .set({
      tableBanned: banned,
      tableBanReason: banned ? reason || "Barred from the live tables." : null,
    })
    .where(eq(users.id, player.id));
  await record(actor, banned ? "user.tableBan" : "user.tableUnban", { type: "user", id: player.id }, { reason });

  return `${player.displayName} ${banned ? "can't sit at" : "can use"} the live tables.`;
});

export const setBrowserBan = operatorAction("admin", async (actor, form) => {
  const player = await targetBelow(actor, form);
  const banned = form.get("banned") === "true";
  const reason = text(form, "reason") || null;

  await db
    .update(users)
    .set({ browserBanned: banned, browserBanReason: banned ? reason : null })
    .where(eq(users.id, player.id));
  if (banned) await closeBrowsersOf(player.id);
  await record(actor, banned ? "browser.ban" : "browser.unban", { type: "user", id: player.id }, { reason });

  return `${player.displayName} ${banned ? "can't rent a browser anymore" : "can rent browsers again"}.`;
});

/**
 * Bans an account, and optionally its email address with it.
 *
 * One form on purpose: without the address, the same person signs up again a minute later, and
 * as a separate step that half gets forgotten.
 */
export const setBanned = operatorAction("admin", async (actor, form) => {
  const player = await targetBelow(actor, form);
  const banned = form.get("banned") === "true";
  const reason = text(form, "reason");
  const block = banned && form.get("blockEmail") === "on" && player.email !== null;

  await db
    .update(users)
    .set({ banned, banReason: banned ? reason || "Suspended by an operator" : null })
    .where(eq(users.id, player.id));

  if (banned) await closeBrowsersOf(player.id);
  if (block) await blockEmail(player.email!, reason || "account banned", actor.id);

  await record(
    actor,
    block ? "user.ban_and_block" : banned ? "user.ban" : "user.unban",
    { type: "user", id: player.id },
    { reason, ...(block && { email: player.email }) },
  );

  if (!banned) return `${player.displayName} can sign in again.`;
  return `${player.displayName} is banned${block ? " and their email address is blocked" : ""}.`;
});

/**
 * Sets a level by hand, or clears it.
 *
 * It sits next to the level someone earned and never adds to what they wagered. Made-up turnover
 * would end up in the leaderboard and the prize draws, and couldn't be told apart afterwards.
 */
export const setLevel = operatorAction("admin", async (actor, form) => {
  const player = await target(form);
  const raw = text(form, "level");
  const level = raw === "" ? null : Number(raw);
  if (level !== null && (!Number.isInteger(level) || level < 1 || level > 10)) {
    throw new Refused("Pick a level from 1 to 10.");
  }

  await db.update(users).set({ levelOverride: level }).where(eq(users.id, player.id));
  await record(actor, level === null ? "level.clear" : "level.set", { type: "user", id: player.id }, {
    from: player.levelOverride,
    to: level,
  });

  return level === null
    ? `${player.displayName} is back on the level they earned.`
    : `${player.displayName} is level ${level} now.`;
});

/**
 * Changes someone's role. Owners only, never your own, and never the last owner.
 *
 * Without that, one stolen moderator session could make itself owner, or the panel could end up
 * with nobody who can give out roles.
 */
export const setRole = operatorAction("owner", async (actor, form) => {
  const player = await target(form);
  const role = text(form, "role");
  if (!["player", "mod", "admin", "owner"].includes(role)) throw new Refused("Pick a role.");
  if (player.id === actor.id) throw new Refused("You can't change your own role.");
  if (player.role === role) throw new Refused(`${player.displayName} already has that role.`);

  if (player.role === "owner") {
    const [{ owners }] = await db
      .select({ owners: sql<number>`count(*)::int` })
      .from(users)
      .where(eq(users.role, "owner"));
    if (owners <= 1) throw new Refused("They're the only owner. Make someone else owner first.");
  }

  await db.update(users).set({ role }).where(eq(users.id, player.id));
  await record(actor, "user.role", { type: "user", id: player.id }, {
    from: player.role,
    to: role,
    username: player.username,
  });

  return `${player.displayName} is ${role} now.`;
});

/**
 * Deletes a player and everything they have. Owners only, because nothing brings it back.
 *
 * Staff accounts have to be made a player first: that step can be undone, and it's logged.
 */
export const deleteUser = operatorAction("owner", async (actor, form) => {
  const player = await targetBelow(actor, form);
  if (player.role !== "player") throw new Refused("Change their role to player first.");
  if (text(form, "confirm").toLowerCase() !== player.username.toLowerCase()) {
    throw new Refused(`Type ${player.displayName} exactly to confirm.`);
  }

  // Tokens on a table belong to a round that other people are playing.
  const [{ live }] = await db.execute<{ live: number }>(sql`
    select (
      (select count(*) from poker_seats where user_id = ${player.id})
      + (select count(*) from crash_bets cb
           join crash_rounds r on r.id = cb.round_id
          where cb.user_id = ${player.id} and r.ended_at is null)
      + (select count(*) from roulette_bets where user_id = ${player.id} and not settled)
      + (select count(*) from blackjack_bets where user_id = ${player.id} and not settled)
    )::int as live
  `);
  if (live > 0) throw new Refused("They're in a live game right now. Try again when it's over.");

  await closeBrowsersOf(player.id);
  // Before the delete, and with the name in it, so the log still says who it was.
  await record(actor, "account.delete", { type: "user", id: player.id }, {
    username: player.displayName,
    role: player.role,
    balance: player.balance,
    totalWagered: player.totalWagered,
    self: false,
  });
  await db.delete(users).where(eq(users.id, player.id));
  await deleteAvatar(player.avatarKey);
  await clearSavedBrowser(player.id);

  return `${player.displayName} is deleted.`;
});
