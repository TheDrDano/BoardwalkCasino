"use server";

import { revalidatePath } from "next/cache";
import { and, eq, isNotNull, isNull, sql } from "drizzle-orm";

import { db } from "@/db";
import {
  auditLog,
  browserBlocklist,
  browserResets,
  browserSessions,
  chatMessages,
  gameConfigs,
  users,
} from "@/db/schema";
import { requireRole } from "@/server/auth";
import { deleteAvatar } from "@/server/avatars";
import { operatorEmail, send } from "@/server/mail";
import { blockEmail, unblockEmail } from "@/server/email-block";
import { BROWSERS_PAUSED, setFlag } from "@/server/settings";
import { adjust } from "@/server/wallet";

/**
 * Operator actions.
 *
 * ============================================================================
 * EVERY ONE OF THESE CHECKS THE ROLE ITSELF AND WRITES AN AUDIT ROW.
 * ============================================================================
 *
 * `src/middleware.ts` only decides which surface a hostname shows, and the
 * Caddyfile only decides what the edge will forward. Neither is authorisation.
 * A Server Action is a POST endpoint that anything can call, so the check lives
 * here, at the top of each function, on every call.
 *
 * `requireRole` throws a 404 rather than a 403 for an under-privileged caller —
 * a signed-in player probing these should not learn that they exist.
 *
 * Note what is NOT here: granting roles. That is `npm run admin:grant` from a
 * shell, deliberately, so a stolen operator session cannot make itself
 * permanent. See src/db/grant-admin.ts.
 */

async function record(
  actorId: string,
  action: string,
  targetType: string | null,
  targetId: string | null,
  meta: Record<string, unknown> = {},
) {
  await db.insert(auditLog).values({ actorId, action, targetType, targetId, meta });
}

/* -------------------------------------------------------------------------- */
/* Chips                                                                       */
/* -------------------------------------------------------------------------- */

export async function adjustChips(formData: FormData) {
  const actor = await requireRole("admin");

  const userId = String(formData.get("userId") ?? "");
  const chips = Number(formData.get("chips") ?? 0);
  const note = String(formData.get("note") ?? "").slice(0, 200);

  if (!userId || !Number.isFinite(chips) || chips === 0) return;

  const credits = Math.round(chips * 100);
  const balance = await adjust(userId, credits, actor.id, note || "Operator adjustment");

  await record(actor.id, credits > 0 ? "chips.grant" : "chips.remove", "user", userId, {
    credits,
    note,
    balanceAfter: balance,
  });

  revalidatePath("/admin/users");
}

/* -------------------------------------------------------------------------- */
/* Moderation                                                                  */
/* -------------------------------------------------------------------------- */

export async function setBanned(formData: FormData) {
  const actor = await requireRole("admin");

  const userId = String(formData.get("userId") ?? "");
  const banned = formData.get("banned") === "true";
  const reason = String(formData.get("reason") ?? "").slice(0, 200);

  if (!userId) return;

  // An operator cannot ban themselves out of the panel, and cannot ban someone
  // who outranks them. Both are trivially reachable by hand-crafting the form,
  // which is exactly why the check is here rather than in the UI.
  const [target] = await db.select().from(users).where(eq(users.id, userId)).limit(1);
  if (!target) return;
  if (target.id === actor.id) return;

  const rank: Record<string, number> = { player: 0, mod: 1, admin: 2, owner: 3 };
  if (rank[target.role] >= rank[actor.role]) return;

  await db
    .update(users)
    .set({ banned, banReason: banned ? reason || "Suspended by an operator" : null })
    .where(eq(users.id, userId));

  await record(actor.id, banned ? "user.ban" : "user.unban", "user", userId, { reason });
  revalidatePath("/admin/users");
}

export async function muteUser(formData: FormData) {
  const actor = await requireRole("mod");

  const userId = String(formData.get("userId") ?? "");
  const minutes = Number(formData.get("minutes") ?? 0);

  if (!userId) return;

  const until = minutes > 0 ? new Date(Date.now() + minutes * 60_000) : null;
  await db.update(users).set({ mutedUntil: until }).where(eq(users.id, userId));

  await record(actor.id, until ? "user.mute" : "user.unmute", "user", userId, { minutes });
  revalidatePath("/admin/users");
}

export async function deleteMessage(formData: FormData) {
  const actor = await requireRole("mod");

  const messageId = String(formData.get("messageId") ?? "");
  if (!messageId) return;

  // Soft delete: the row stays so the audit trail and any later dispute still
  // have the text. Hard-deleting it would leave "user was banned for chat" with
  // no chat to point at.
  await db
    .update(chatMessages)
    .set({ deleted: true, deletedBy: actor.id })
    .where(eq(chatMessages.id, messageId));

  await record(actor.id, "chat.delete", "message", messageId);
  revalidatePath("/admin/chat");
}

/* -------------------------------------------------------------------------- */
/* Roles                                                                       */
/* -------------------------------------------------------------------------- */

const RANK: Record<string, number> = { player: 0, mod: 1, admin: 2, owner: 3 };

/**
 * Grants or removes an operator role.
 *
 * ============================================================================
 * OWNERS ONLY, AND THE THREE GUARDS BELOW ARE THE WHOLE SAFETY OF IT.
 * ============================================================================
 *
 * Role escalation through a web UI is how one stolen session becomes permanent
 * ownership of the estate, which is why the bootstrap path is still a shell
 * command (`npm run admin:grant`) and always will be — you cannot lock yourself
 * out of the shell by losing a cookie.
 *
 * Given that, letting an OWNER manage the team from the panel is a reasonable
 * trade rather than a hole, provided:
 *
 *   1. Only `owner` can call it. An admin cannot promote themselves, and a mod
 *      cannot promote anyone — so compromising the more numerous, less careful
 *      accounts gains nothing.
 *   2. Nobody can change their OWN role. That blocks the two obvious abuses at
 *      once: a compromised owner quietly demoting the real one is still
 *      possible, but an admin cannot self-promote, and an owner cannot
 *      accidentally demote themselves and lock the panel.
 *   3. The last owner cannot be demoted. Otherwise the panel reaches a state
 *      where nobody can grant roles and recovery means a shell anyway.
 *
 * Every change writes an audit row naming the actor, the target and both roles.
 */
export async function setRole(formData: FormData) {
  const actor = await requireRole("owner");

  const userId = String(formData.get("userId") ?? "");
  const role = String(formData.get("role") ?? "");

  if (!userId || !(role in RANK)) return;

  // Guard 2: no self-service.
  if (userId === actor.id) return;

  const [target] = await db.select().from(users).where(eq(users.id, userId)).limit(1);
  if (!target) return;
  if (target.role === role) return;

  // Guard 3: never remove the last owner.
  if (target.role === "owner" && role !== "owner") {
    const [{ count }] = await db
      .select({ count: sql<number>`count(*)::int` })
      .from(users)
      .where(eq(users.role, "owner"));

    if (Number(count) <= 1) return;
  }

  await db.update(users).set({ role }).where(eq(users.id, userId));

  await record(actor.id, "user.role", "user", userId, {
    from: target.role,
    to: role,
    username: target.username,
  });

  revalidatePath("/admin/users");
}

/* -------------------------------------------------------------------------- */
/* Levels                                                                      */
/* -------------------------------------------------------------------------- */

/**
 * Sets or clears an operator level override.
 *
 * ============================================================================
 * THIS DOES NOT TOUCH `total_wagered`, AND THAT IS THE WHOLE DESIGN.
 * ============================================================================
 *
 * The lazy way to grant someone level 5 is to add turnover until the derived
 * level reaches it. That would put play in their history that never happened —
 * inflating the leaderboards, weighting their sweepstakes tickets, and
 * corrupting the one number the levelling system is supposed to measure. And it
 * is irreversible: you cannot tell invented turnover from real turnover
 * afterwards.
 *
 * An override sits alongside the earned level instead. Clearing it returns the
 * account to exactly where its own play puts it.
 */
export async function setLevel(formData: FormData) {
  const actor = await requireRole("admin");

  const userId = String(formData.get("userId") ?? "");
  const raw = String(formData.get("level") ?? "").trim();

  if (!userId) return;

  // An empty value clears the override rather than meaning level 0.
  const level = raw === "" ? null : Number(raw);
  if (level !== null && (!Number.isInteger(level) || level < 1 || level > 10)) return;

  const [target] = await db.select().from(users).where(eq(users.id, userId)).limit(1);
  if (!target) return;

  await db.update(users).set({ levelOverride: level }).where(eq(users.id, userId));

  await record(actor.id, level === null ? "level.clear" : "level.set", "user", userId, {
    from: target.levelOverride,
    to: level,
    earnedFrom: target.totalWagered,
  });

  revalidatePath("/admin/users");
}

/**
 * Bars an account from the live tables without banning it from the site.
 *
 * Two separate punishments for two separate things — see the column comment in
 * src/db/schema.ts. Someone abandoning poker hands is ruining the game for five
 * other people; that does not mean taking away the solo games they were playing
 * perfectly well.
 */
export async function setTableBan(formData: FormData) {
  const actor = await requireRole("mod");

  const userId = String(formData.get("userId") ?? "");
  const banned = formData.get("banned") === "true";
  const reason = String(formData.get("reason") ?? "").slice(0, 200);

  if (!userId) return;

  const [target] = await db.select().from(users).where(eq(users.id, userId)).limit(1);
  if (!target || target.id === actor.id) return;

  if (RANK[target.role] >= RANK[actor.role]) return;

  await db
    .update(users)
    .set({
      tableBanned: banned,
      tableBanReason: banned ? reason || "Barred from the live tables." : null,
    })
    .where(eq(users.id, userId));

  await record(actor.id, banned ? "user.tableBan" : "user.tableUnban", "user", userId, { reason });
  revalidatePath("/admin/users");
}

/* -------------------------------------------------------------------------- */
/* Games                                                                       */
/* -------------------------------------------------------------------------- */

export async function updateGame(formData: FormData) {
  const actor = await requireRole("admin");

  const key = String(formData.get("key") ?? "");
  if (!key) return;

  const enabled = formData.get("enabled") === "on";
  const minBet = Math.max(1, Math.round(Number(formData.get("minChips") ?? 0.1) * 100));
  const maxBet = Math.max(minBet, Math.round(Number(formData.get("maxChips") ?? 1000) * 100));
  const houseEdgeBp = Math.max(0, Math.min(2_000, Number(formData.get("houseEdgeBp") ?? 100)));

  await db
    .update(gameConfigs)
    .set({ enabled, minBet, maxBet, houseEdgeBp, updatedAt: new Date() })
    .where(eq(gameConfigs.key, key));

  await record(actor.id, "game.update", "game", key, { enabled, minBet, maxBet, houseEdgeBp });
  revalidatePath("/admin/games");
}

/* -------------------------------------------------------------------------- */
/* Reconciliation                                                              */
/* -------------------------------------------------------------------------- */

/**
 * Proves the invariant: every balance equals the sum of that user's ledger.
 *
 * `users.balance` is a cache of `sum(transactions.amount)`, written in the same
 * database transaction. They cannot drift — and this is how you find out if
 * they ever did, rather than hearing it from a player.
 */
export async function reconcile() {
  await requireRole("admin");

  const rows = await db.execute<{
    id: string;
    username: string;
    balance: string;
    ledger: string;
  }>(sql`
    select u.id, u.username, u.balance,
           coalesce((select sum(t.amount) from transactions t where t.user_id = u.id), 0) as ledger
      from users u
     where u.balance <> coalesce(
             (select sum(t.amount) from transactions t where t.user_id = u.id), 0)
     limit 50
  `);

  return rows.map((row) => ({
    id: row.id,
    username: row.username,
    balance: Number(row.balance),
    ledger: Number(row.ledger),
    drift: Number(row.balance) - Number(row.ledger),
  }));
}

/* -------------------------------------------------------------------------- */
/* Deletion                                                                    */
/* -------------------------------------------------------------------------- */

/**
 * Deletes a player account outright.
 *
 * OWNER-ONLY, unlike the ban and mute controls next to it in the panel. Banning
 * is reversible and leaves the evidence in place; this does not. An account
 * that turns out to have been deleted by mistake, or by a stolen moderator
 * session, cannot be brought back from anything the panel holds.
 *
 * The rules are otherwise the self-service ones in src/server/account.ts, and
 * the reasoning for hard-deleting rather than tombstoning lives there. Two
 * extra guards apply because someone else is pressing the button:
 *
 *  - No deleting another OPERATOR. Removing a colleague's account is a
 *    conversation, not a click, and the correct first step is demoting them
 *    with `setRole` — which is reversible and logged.
 *  - No deleting yourself from here. `deleteAccount` on the profile page is the
 *    route for that, and it asks for a password; this form does not.
 */
export async function deleteUser(formData: FormData) {
  const actor = await requireRole("owner");

  const userId = String(formData.get("userId") ?? "");
  const confirm = String(formData.get("confirm") ?? "").trim();
  if (!userId || userId === actor.id) return;

  const [target] = await db.select().from(users).where(eq(users.id, userId)).limit(1);
  if (!target) return;

  // Typing the name is the whole safety mechanism here — there is no password
  // step on an operator deleting someone else, and the rows either side of this
  // one in the table belong to different people.
  if (confirm.toLowerCase() !== target.username.toLowerCase()) return;

  if (target.role !== "player") return;

  // Same reason as the self-service path: a stack in front of other players or
  // an unsettled live bet belongs to a game in progress.
  const [{ live }] = await db.execute<{ live: number }>(sql`
    select (
      (select count(*) from poker_seats where user_id = ${userId})
      + (select count(*) from crash_bets cb
           join crash_rounds r on r.id = cb.round_id
          where cb.user_id = ${userId} and r.ended_at is null)
      + (select count(*) from roulette_bets rb
          where rb.user_id = ${userId} and rb.settled = false)
    )::int as live
  `);

  if (live > 0) return;

  // Before the delete, so `actor_id` still resolves and the username survives
  // the row it came from.
  await record(actor.id, "account.delete", "user", userId, {
    username: target.displayName,
    role: target.role,
    balance: target.balance,
    totalWagered: target.totalWagered,
    self: false,
  });

  await db.delete(users).where(eq(users.id, userId));
  await deleteAvatar(target.avatarKey);

  revalidatePath("/admin/users");
}

/* -------------------------------------------------------------------------- */
/* Browser watchdog                                                            */
/* -------------------------------------------------------------------------- */

/**
 * Adds a blocklist pattern.
 *
 * Stored as a regular expression, matched case-insensitively, and applied on
 * top of the fixed list in shared/browser-policy.mjs. It is validated HERE
 * rather than at match time — an invalid pattern is skipped when matching, so a
 * typo would otherwise become a block that silently never fires.
 */
export async function addBrowserBlock(formData: FormData) {
  const actor = await requireRole("admin");

  const kind = String(formData.get("kind") ?? "");
  const pattern = String(formData.get("pattern") ?? "").trim();
  const reason = String(formData.get("reason") ?? "").trim() || null;

  if (kind !== "search" && kind !== "host") return;
  if (!pattern || pattern.length > 200) return;

  try {
    new RegExp(pattern, "i");
  } catch {
    return;
  }

  await db.insert(browserBlocklist).values({ kind, pattern, reason, createdBy: actor.id });
  await record(actor.id, "browser.block.add", "pattern", pattern, { kind, reason });

  revalidatePath("/admin/browser");
}

export async function removeBrowserBlock(formData: FormData) {
  const actor = await requireRole("admin");

  const id = String(formData.get("id") ?? "");
  if (!id) return;

  const [gone] = await db
    .delete(browserBlocklist)
    .where(eq(browserBlocklist.id, id))
    .returning({ pattern: browserBlocklist.pattern, kind: browserBlocklist.kind });

  if (gone) {
    await record(actor.id, "browser.block.remove", "pattern", gone.pattern, { kind: gone.kind });
  }

  revalidatePath("/admin/browser");
}

/**
 * Ends someone's browser session.
 *
 * Revoking does NOT wipe the profile — that container is bound to its user and
 * keeps their history and logins for the next session. It ends the link, which
 * is what "kick them out" means here.
 */
export async function revokeBrowserSession(formData: FormData) {
  const actor = await requireRole("admin");

  const id = String(formData.get("id") ?? "");
  if (!id) return;

  const [gone] = await db
    .update(browserSessions)
    .set({ revokedAt: new Date() })
    .where(and(eq(browserSessions.id, id), isNull(browserSessions.revokedAt)))
    .returning({
      slot: browserSessions.slot,
      userId: browserSessions.userId,
      member: browserSessions.poolMember,
    });

  if (gone) {
    // Kicking somebody out wipes the browser behind them. An operator ending a
    // session because of what was on screen does not want that left sitting
    // there for the next person.
    await db
      .insert(browserResets)
      .values({ member: gone.member, reason: "revoked by an operator", action: "close" })
      .onConflictDoUpdate({
        target: browserResets.member,
        set: { requestedAt: new Date(), reason: "revoked by an operator", action: "close" },
      });

    await record(actor.id, "browser.session.revoke", "user", gone.userId, { slot: gone.slot });
  }

  revalidatePath("/admin/browser");
}

/* -------------------------------------------------------------------------- */
/* Email                                                                       */
/* -------------------------------------------------------------------------- */

/**
 * Sends a message to one player, or to everyone.
 *
 * ============================================================================
 * OWNER-ONLY, AND "EVERYONE" HAS TO BE TYPED OUT.
 * ============================================================================
 *
 * This is the one control in the panel whose blast radius leaves the building.
 * A bad chip adjustment is a database row somebody can undo; a bad mail-out is
 * in other people's inboxes and cannot be recalled, and enough of them puts the
 * estate's whole sending domain on a blocklist — which would take the OTM
 * password resets down with it, not just the casino.
 *
 * So: owners only, the audience is explicit rather than a default, and sending
 * to everyone requires typing the word. The body is plain text and is escaped
 * into the html template — an operator writing a message is not a reason to let
 * markup into an email.
 *
 * Failures are counted and reported rather than thrown. Half a mail-out that
 * reports success is worse than one that says "412 of 460".
 */
export async function sendPlayerEmail(formData: FormData) {
  const actor = await requireRole("owner");

  const subject = String(formData.get("subject") ?? "").trim().slice(0, 160);
  const body = String(formData.get("body") ?? "").trim().slice(0, 8_000);
  const audience = String(formData.get("audience") ?? "");
  const userId = String(formData.get("userId") ?? "");
  const confirm = String(formData.get("confirm") ?? "").trim().toLowerCase();

  if (!subject || !body) return;

  let recipients: Array<{ id: string; email: string | null; displayName: string }> = [];

  if (audience === "one") {
    if (!userId) return;
    recipients = await db
      .select({ id: users.id, email: users.email, displayName: users.displayName })
      .from(users)
      .where(eq(users.id, userId))
      .limit(1);
  } else if (audience === "all") {
    // The word, typed. A dropdown that happens to be on "everyone" is not a
    // decision, and this is the action that cannot be taken back.
    if (confirm !== "everyone") return;

    recipients = await db
      .select({ id: users.id, email: users.email, displayName: users.displayName })
      .from(users)
      .where(and(isNotNull(users.email), eq(users.banned, false)));
  } else {
    return;
  }

  const addressed = recipients.filter((row) => Boolean(row.email));

  let sent = 0;
  let failed = 0;

  for (const row of addressed) {
    const message = operatorEmail(subject, body, row.displayName);
    const result = await send(row.email!, message.subject, message.text, message.html);
    if (result.delivered) sent += 1;
    else failed += 1;
  }

  await record(actor.id, "email.send", audience === "one" ? "user" : "broadcast", userId || null, {
    subject,
    audience,
    recipients: addressed.length,
    sent,
    failed,
  });

  revalidatePath("/admin/email");
}

/**
 * The browser kill switch.
 *
 * ============================================================================
 * IT STOPS SESSIONS THAT ARE ALREADY OPEN, NOT JUST NEW ONES.
 * ============================================================================
 *
 * The browsers are the one part of this product that reaches the public
 * internet from this machine, so the switch exists for the moment something is
 * wrong: an abuse report, a pattern in the watchdog, a host under load. A
 * control that only stops NEW sessions leaves whatever prompted it running for
 * up to six hours, which is not a kill switch.
 *
 * Turning it on therefore also revokes every live session and closes the
 * browsers behind them. Nobody is left paying for a browser they cannot reach —
 * the meter stops with the session.
 */
export async function setBrowsersPaused(formData: FormData) {
  const actor = await requireRole("admin");

  const paused = String(formData.get("paused") ?? "") === "true";
  await setFlag(BROWSERS_PAUSED, paused, actor.id);

  let stopped = 0;

  if (paused) {
    const ended = await db
      .update(browserSessions)
      .set({ revokedAt: new Date() })
      .where(isNull(browserSessions.revokedAt))
      .returning({ member: browserSessions.poolMember });

    stopped = ended.length;

    for (const row of ended) {
      await db
        .insert(browserResets)
        .values({ member: row.member, reason: "browsers paused", action: "close" })
        .onConflictDoUpdate({
          target: browserResets.member,
          set: { requestedAt: new Date(), reason: "browsers paused", action: "close" },
        });
    }
  }

  await record(actor.id, paused ? "browser.pause" : "browser.resume", "setting", BROWSERS_PAUSED, {
    stopped,
  });

  revalidatePath("/admin/browser");
}

/* -------------------------------------------------------------------------- */
/* Browser bans and blocked addresses                                          */
/* -------------------------------------------------------------------------- */

/**
 * Bars an account from the browsers, without touching the rest of the site.
 *
 * Any live session ends immediately and the browser behind it closes — a ban
 * that waits for somebody to shut their own tab is not a ban.
 */
export async function setBrowserBan(formData: FormData) {
  const actor = await requireRole("admin");

  const userId = String(formData.get("userId") ?? "");
  const banned = String(formData.get("banned") ?? "") === "true";
  const reason = String(formData.get("reason") ?? "").trim() || null;

  if (!userId || userId === actor.id) return;

  await db
    .update(users)
    .set({ browserBanned: banned, browserBanReason: banned ? reason : null })
    .where(eq(users.id, userId));

  if (banned) {
    const ended = await db
      .update(browserSessions)
      .set({ revokedAt: new Date() })
      .where(and(eq(browserSessions.userId, userId), isNull(browserSessions.revokedAt)))
      .returning({ member: browserSessions.poolMember });

    for (const row of ended) {
      await db
        .insert(browserResets)
        .values({ member: row.member, reason: "browser ban", action: "close" })
        .onConflictDoUpdate({
          target: browserResets.member,
          set: { requestedAt: new Date(), reason: "browser ban", action: "close" },
        });
    }
  }

  await record(actor.id, banned ? "browser.ban" : "browser.unban", "user", userId, { reason });
  revalidatePath("/admin/users");
}

/**
 * Blocks an address from ever making a new account.
 *
 * ============================================================================
 * THIS IS THE HALF OF A BAN THAT ACTUALLY STICKS.
 * ============================================================================
 *
 * Banning an account stops one account. Blocking the address is what stops the
 * same person signing up again a minute later — which is the entire reason an
 * email was required in the first place.
 *
 * A value starting with `@` blocks a whole domain. That is for disposable-mail
 * providers, and it is a big hammer: it catches everyone on that domain,
 * including people who have done nothing.
 */
export async function addEmailBlock(formData: FormData) {
  const actor = await requireRole("admin");

  const address = String(formData.get("email") ?? "").trim();
  const reason = String(formData.get("reason") ?? "").trim() || null;

  if (!address || address.length > 254) return;

  await blockEmail(address, reason, actor.id);
  await record(actor.id, "email.block", "email", address, { reason });

  revalidatePath("/admin/users");
}

export async function removeEmailBlock(formData: FormData) {
  const actor = await requireRole("admin");

  const value = String(formData.get("value") ?? "");
  if (!value) return;

  await unblockEmail(value);
  await record(actor.id, "email.unblock", "email", value, {});

  revalidatePath("/admin/users");
}

/**
 * Bans an account AND blocks its address in one action.
 *
 * The common case: the two halves are almost always wanted together, and doing
 * them as separate clicks is how the second one gets forgotten — which leaves a
 * ban that lasts until the person opens the signup page again.
 */
export async function banAndBlock(formData: FormData) {
  const actor = await requireRole("admin");

  const userId = String(formData.get("userId") ?? "");
  const reason = String(formData.get("reason") ?? "").trim() || null;
  if (!userId || userId === actor.id) return;

  const [target] = await db.select().from(users).where(eq(users.id, userId)).limit(1);
  if (!target || target.role !== "player") return;

  await db.update(users).set({ banned: true, banReason: reason }).where(eq(users.id, userId));

  if (target.email) await blockEmail(target.email, reason ?? "account banned", actor.id);

  const ended = await db
    .update(browserSessions)
    .set({ revokedAt: new Date() })
    .where(and(eq(browserSessions.userId, userId), isNull(browserSessions.revokedAt)))
    .returning({ member: browserSessions.poolMember });

  for (const row of ended) {
    await db
      .insert(browserResets)
      .values({ member: row.member, reason: "banned", action: "close" })
      .onConflictDoUpdate({
        target: browserResets.member,
        set: { requestedAt: new Date(), reason: "banned", action: "close" },
      });
  }

  await record(actor.id, "user.ban_and_block", "user", userId, {
    username: target.username,
    email: target.email,
    reason,
  });

  revalidatePath("/admin/users");
}
