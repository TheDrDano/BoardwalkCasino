"use server";

import { and, eq, isNotNull } from "drizzle-orm";

import { db } from "@/db";
import { browserBlocklist, chatMessages, gameConfigs, users } from "@/db/schema";
import { GAMES_BY_KEY } from "@/lib/games";
import { operatorAction, record, Refused, text } from "@/server/admin/action";
import { closeAllBrowsers, closeBrowserSession } from "@/server/admin/close-browsers";
import { blockEmail, unblockEmail } from "@/server/email-block";
import { operatorEmail, send } from "@/server/mail";
import { clearSavedBrowser } from "@/server/saved-browsers";
import { BROWSERS_PAUSED, setFlag } from "@/server/settings";

const nameOf = (key: string) => GAMES_BY_KEY[key]?.name ?? key;

/* ------------------------------------------------------------------ games */

/** Closing a game stops new bets on the server, also for players who have the page open. */
export const setGameOpen = operatorAction("admin", async (actor, form) => {
  const key = text(form, "key");
  const enabled = form.get("open") === "true";

  const [game] = await db
    .update(gameConfigs)
    .set({ enabled, updatedAt: new Date() })
    .where(eq(gameConfigs.key, key))
    .returning({ key: gameConfigs.key });
  if (!game) throw new Refused("That game doesn't exist.");

  await record(actor, enabled ? "game.open" : "game.close", { type: "game", id: key });
  return `${nameOf(key)} is ${enabled ? "open" : "closed"}.`;
});

export const updateGame = operatorAction("admin", async (actor, form) => {
  const key = text(form, "key");
  const [before] = await db.select().from(gameConfigs).where(eq(gameConfigs.key, key)).limit(1);
  if (!before) throw new Refused("That game doesn't exist.");

  const whole = (name: string, fallback: number) =>
    form.has(name) ? Number(text(form, name)) : fallback;
  const minBet = whole("minBet", before.minBet);
  const maxBet = whole("maxBet", before.maxBet);
  // Shown and typed as a percentage, stored in hundredths of one.
  const houseEdgeBp = form.has("edge")
    ? Math.round(Number(text(form, "edge")) * 100)
    : before.houseEdgeBp;

  if (!Number.isSafeInteger(minBet) || !Number.isSafeInteger(maxBet) || minBet < 1) {
    throw new Refused("Bets have to be whole tokens, 1 or more.");
  }
  if (maxBet < minBet) throw new Refused("The highest bet can't be below the lowest.");
  if (!Number.isInteger(houseEdgeBp) || houseEdgeBp < 0 || houseEdgeBp > 2_000) {
    throw new Refused("The house edge has to be between 0 and 20%.");
  }

  await db
    .update(gameConfigs)
    .set({ minBet, maxBet, houseEdgeBp, updatedAt: new Date() })
    .where(eq(gameConfigs.key, key));
  await record(actor, "game.update", { type: "game", id: key }, { minBet, maxBet, houseEdgeBp });
  return "Saved.";
});

/* ------------------------------------------------------------------- chat */

/** The text stays in the database, so a ban over chat still has the chat to point at. */
export const deleteMessage = operatorAction("mod", async (actor, form) => {
  const id = text(form, "messageId");
  const [message] = await db
    .update(chatMessages)
    .set({ deleted: true, deletedBy: actor.id })
    .where(eq(chatMessages.id, id))
    .returning({ body: chatMessages.body, userId: chatMessages.userId });
  if (!message) throw new Refused("That message is gone already.");

  await record(actor, "chat.delete", { type: "user", id: message.userId }, { message: message.body });
  return "Deleted.";
});

/* --------------------------------------------------------------- browsers */

/** The off switch also ends what's open: one that only stops new sessions isn't an off switch. */
export const setBrowsersPaused = operatorAction("admin", async (actor, form) => {
  const paused = form.get("paused") === "true";
  await setFlag(BROWSERS_PAUSED, paused, actor.id);
  const stopped = paused ? (await closeAllBrowsers()).length : 0;

  await record(actor, paused ? "browser.pause" : "browser.resume", {
    type: "setting",
    id: BROWSERS_PAUSED,
  }, { stopped });

  if (!paused) return "Browsers are on again.";
  return stopped > 0 ? `Browsers are off, and ${stopped} were closed.` : "Browsers are off.";
});

export const revokeBrowserSession = operatorAction("admin", async (actor, form) => {
  const ended = await closeBrowserSession(text(form, "id"));
  if (!ended) throw new Refused("That session was over already.");
  await record(actor, "browser.session.revoke", { type: "user", id: ended.userId }, { slot: ended.slot });
  return "Closed.";
});

/** What was saved for their next visit. It can't be brought back. */
export const clearPlayerBrowser = operatorAction("admin", async (actor, form) => {
  const id = text(form, "userId");
  const [player] = await db.select({ name: users.displayName }).from(users).where(eq(users.id, id)).limit(1);
  if (!player) throw new Refused("That player is gone already.");
  await clearSavedBrowser(id);
  await record(actor, "browser.clear", { type: "user", id });
  return `${player.name}'s saved browser is deleted.`;
});

export const addBrowserBlock = operatorAction("admin", async (actor, form) => {
  const kind = text(form, "kind");
  const pattern = text(form, "pattern", 201);
  const reason = text(form, "reason") || null;
  if (kind !== "search" && kind !== "host") throw new Refused("Pick what to block.");
  if (!pattern || pattern.length > 200) throw new Refused("Enter something to block, up to 200 characters.");

  // Checked now, because a broken pattern is skipped when it's matched and would never block.
  try {
    new RegExp(pattern, "i");
  } catch {
    throw new Refused("That isn't a valid pattern. Plain words always work.");
  }

  await db.insert(browserBlocklist).values({ kind, pattern, reason, createdBy: actor.id });
  await record(actor, "browser.block.add", { type: "pattern", id: pattern }, { kind, reason });
  return "Blocked.";
});

export const removeBrowserBlock = operatorAction("admin", async (actor, form) => {
  const [gone] = await db
    .delete(browserBlocklist)
    .where(eq(browserBlocklist.id, text(form, "id")))
    .returning({ pattern: browserBlocklist.pattern, kind: browserBlocklist.kind });
  if (!gone) throw new Refused("That was removed already.");
  await record(actor, "browser.block.remove", { type: "pattern", id: gone.pattern }, { kind: gone.kind });
  return "Removed.";
});

/* ------------------------------------------------------------------ email */

export const addEmailBlock = operatorAction("admin", async (actor, form) => {
  const address = text(form, "email", 254);
  const reason = text(form, "reason") || null;
  if (!/^[^\s@]*@[^\s@]+\.[^\s@]+$/.test(address)) {
    throw new Refused("Enter an email address, or @ and a domain.");
  }
  await blockEmail(address, reason, actor.id);
  await record(actor, "email.block", { type: "email", id: address }, { reason });
  return `${address} is blocked.`;
});

export const removeEmailBlock = operatorAction("admin", async (actor, form) => {
  const value = text(form, "value", 254);
  await unblockEmail(value);
  await record(actor, "email.unblock", { type: "email", id: value });
  return `${value} can sign up again.`;
});

/**
 * Emails one player, or everyone.
 *
 * Owners only, and "everyone" has to be typed: this can't be undone, and enough bad mail gets
 * the sending domain blocked, with every other product that uses it.
 */
export const sendPlayerEmail = operatorAction("owner", async (actor, form) => {
  const subject = text(form, "subject", 160);
  const body = text(form, "body", 8_000);
  const to = text(form, "to", 254);
  const everyone = form.get("audience") === "all";
  if (!subject || !body) throw new Refused("Write a subject and a message.");
  if (everyone && text(form, "confirm").toLowerCase() !== "everyone") {
    throw new Refused("To send to everyone, type the word everyone.");
  }

  const reachable = db
    .select({ id: users.id, email: users.email, name: users.displayName })
    .from(users);
  const recipients = everyone
    ? await reachable.where(and(isNotNull(users.email), eq(users.banned, false)))
    : await reachable.where(and(isNotNull(users.email), eq(users.username, to.toLowerCase())));
  if (recipients.length === 0) {
    throw new Refused(everyone ? "Nobody has an email address yet." : `No player called ${to} has an email address.`);
  }

  let sent = 0;
  let reason = "";
  for (const player of recipients) {
    const message = operatorEmail(subject, body, player.name);
    const result = await send(player.email!, message.subject, message.text, message.html);
    if (result.delivered) sent += 1;
    else reason = result.reason ?? "";
  }
  const failed = recipients.length - sent;

  await record(
    actor,
    "email.send",
    everyone ? { type: "broadcast", id: "everyone" } : { type: "user", id: recipients[0].id },
    { subject, audience: everyone ? "all" : "one", recipients: recipients.length, sent, failed },
  );

  if (sent === 0) throw new Refused(`It wasn't sent. ${reason}`);
  return failed > 0 ? `Sent to ${sent}. ${failed} didn't go through. ${reason}` : `Sent to ${sent}.`;
});
