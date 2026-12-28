import "server-only";

import { eq, sql } from "drizzle-orm";

import { db } from "@/db";
import { deleteAvatar, storeAvatar } from "@/server/avatars";
import { clearSavedBrowser } from "@/server/saved-browsers";
import { emailBlocked } from "@/server/email-block";
import { limitPasswordCheck } from "@/server/limits";
import { auditLog, users } from "@/db/schema";
import {
  destroySession,
  EMAIL_MAX_LENGTH,
  EMAIL_PATTERN,
  hashPassword,
  isUniqueViolation,
  requireUser,
  RESERVED_USERNAMES,
  USERNAME_PATTERN,
  verifyPassword,
} from "@/server/auth";

/**
 * Self-service account settings: username, email, password.
 *
 * Separate from src/server/admin/ on purpose. Everything here acts on the
 * CALLER'S OWN row and never takes a user id from the form — an action that
 * accepted `userId` would be an account-takeover endpoint one missing check
 * away, and there is no reason for it to exist when `requireUser()` already
 * knows who is asking.
 */

export type AccountState = { error?: string; ok?: string };

/** A username change every 30 days. See the comment in `changeUsername`. */
const RENAME_COOLDOWN_MS = 30 * 24 * 60 * 60 * 1000;

/**
 * Changes the caller's username.
 *
 * ============================================================================
 * RATE-LIMITED TO ONCE A MONTH, BECAUSE THIS IS A CHAT PRODUCT.
 * ============================================================================
 *
 * Names appear next to messages in the lobby, on the leaderboards and at every
 * poker seat. Free instant renaming is the standard way to impersonate someone:
 * take their name the moment they change theirs, or cycle names to shake off a
 * reputation between sessions. A month is long enough that neither is a usable
 * tactic and short enough that a genuine change of mind is fine.
 *
 * The old name is NOT reserved afterwards. Holding every previous name forever
 * exhausts the namespace for the sake of a rare problem, and the audit row
 * below is what actually answers "who used to be called that".
 */
export async function changeUsername(formData: FormData): Promise<AccountState> {
  const user = await requireUser();

  const raw = String(formData.get("username") ?? "").trim();
  const username = raw.toLowerCase();

  if (username === user.username) return { error: "That is already your username." };
  if (!USERNAME_PATTERN.test(username)) {
    return { error: "Usernames are 3-20 characters: lowercase letters, numbers and underscore." };
  }
  if (RESERVED_USERNAMES.has(username)) return { error: "That username is reserved." };

  const since = Date.now() - RENAME_COOLDOWN_MS;
  const [lastRename] = await db
    .select({ createdAt: auditLog.createdAt })
    .from(auditLog)
    .where(
      sql`${auditLog.actorId} = ${user.id}
          and ${auditLog.action} = 'account.username'
          and ${auditLog.createdAt} > ${new Date(since).toISOString()}::timestamptz`,
    )
    .limit(1);

  if (lastRename) {
    const nextAt = new Date(lastRename.createdAt.getTime() + RENAME_COOLDOWN_MS);
    return { error: `You can change your username again on ${nextAt.toLocaleDateString()}.` };
  }

  try {
    // The unique index is what actually prevents a collision; this update
    // either takes the name or violates it, with no window in between for a
    // concurrent signup to squeeze into.
    await db
      .update(users)
      // `displayName` carries the capitalisation the player typed; `username`
      // is the lowercase identity used for lookups and uniqueness.
      .set({ username, displayName: raw })
      .where(eq(users.id, user.id));
  } catch (error) {
    if (!isUniqueViolation(error)) throw error;
    return { error: "That username is taken." };
  }

  await db.insert(auditLog).values({
    actorId: user.id,
    action: "account.username",
    targetType: "user",
    targetId: user.id,
    meta: { from: user.username, to: username },
  });

  return { ok: `You are now ${raw}.` };
}

/** Sets or clears the caller's email address. */
export async function changeEmail(formData: FormData): Promise<AccountState> {
  const user = await requireUser();

  const raw = String(formData.get("email") ?? "").trim().toLowerCase();

  // Clearing it is allowed: email is optional here, and an account that never
  // wanted one should be able to take it back off.
  if (!raw) {
    if (user.googleSub && !user.passwordHash) {
      return { error: "Set a password first, or you could lock yourself out." };
    }
    await db
      .update(users)
      .set({ email: null, emailVerifiedAt: null })
      .where(eq(users.id, user.id));
    return { ok: "Email removed." };
  }
  if (raw === user.email) return { ok: "That's already your email." };

  // The same pattern sign-up uses. Two copies is how one of them ended up
  // rejecting every address with an S in it — see EMAIL_PATTERN.
  if (raw.length > EMAIL_MAX_LENGTH || !EMAIL_PATTERN.test(raw)) {
    return { error: "That does not look like an email." };
  }

  if (await emailBlocked(raw)) return { error: "That email address can't be used here." };

  try {
    // Nobody has proven they own the new address, so it doesn't inherit the old one's proof.
    await db
      .update(users)
      .set({ email: raw, emailVerifiedAt: null })
      .where(eq(users.id, user.id));
  } catch (error) {
    if (!isUniqueViolation(error)) throw error;
    return { error: "That email is already on another account." };
  }

  return { ok: "Email saved. You can now sign in with it." };
}

/** Changes the caller's password, after proving they know the current one. */
export async function changePassword(formData: FormData): Promise<AccountState> {
  const user = await requireUser();

  const current = String(formData.get("current") ?? "");
  const next = String(formData.get("next") ?? "");

  if (next.length < 8) return { error: "New password must be at least 8 characters." };

  // Requiring the current password is what stops a borrowed unlocked laptop
  // from becoming a permanent account takeover. An account made with Google
  // has none yet, so the first one can simply be set.
  if (user.passwordHash) {
    limitPasswordCheck(user.id);
    if (!(await verifyPassword(current, user.passwordHash))) {
      return { error: "That is not your current password." };
    }
  }

  await db
    .update(users)
    .set({ passwordHash: await hashPassword(next) })
    .where(eq(users.id, user.id));

  // NOTE: other sessions are deliberately left alive. Killing them is the
  // right call when a password change is a compromise response, and the wrong
  // one when it is routine — and this product has no way to tell the two
  // apart, no email to warn on, and no real money at stake. Signing someone
  // out of the phone in their pocket because they tidied up a password on a
  // laptop is the worse default here.
  return { ok: user.passwordHash ? "Password changed." : "Password set. You can sign in with it now." };
}

/** Disconnects Google. Refused while it's the only way in. */
export async function disconnectGoogle(): Promise<AccountState> {
  const user = await requireUser();
  if (!user.googleSub) return { ok: "Google isn't connected." };
  if (!user.passwordHash) return { error: "Set a password first, or you couldn't sign in again." };

  await db.update(users).set({ googleSub: null }).where(eq(users.id, user.id));
  return { ok: "Google disconnected." };
}

/* -------------------------------------------------------------------------- */
/* Profile picture                                                             */
/* -------------------------------------------------------------------------- */

/**
 * Uploads a profile picture, or removes the current one.
 *
 * Validation lives entirely in `src/server/avatars.ts` — format sniffed from
 * the bytes, size and dimensions capped, SVG refused. This function only
 * handles the account side: swap the key, then delete the file the row used to
 * point at.
 *
 * ORDER MATTERS. The row is updated FIRST and the old file removed after. The
 * other way round leaves a window where the row points at a file that is
 * already gone, and every avatar request in that window 404s. Doing it this way
 * the worst case is an orphaned file, which costs a few kilobytes and nothing
 * else.
 */
export async function changeAvatar(formData: FormData): Promise<AccountState> {
  const user = await requireUser();

  if (formData.get("remove") === "true") {
    await db.update(users).set({ avatarKey: null }).where(eq(users.id, user.id));
    await deleteAvatar(user.avatarKey);
    return { ok: "Picture removed." };
  }

  const file = formData.get("avatar");
  if (!(file instanceof File) || file.size === 0) {
    return { error: "Choose an image first." };
  }

  const stored = await storeAvatar(file);
  if (!stored.ok) return { error: stored.error };

  await db.update(users).set({ avatarKey: stored.key }).where(eq(users.id, user.id));
  await deleteAvatar(user.avatarKey);

  return { ok: "Picture updated." };
}

/* -------------------------------------------------------------------------- */
/* Deletion                                                                    */
/* -------------------------------------------------------------------------- */

/**
 * Deletes the caller's account, for real.
 *
 * ============================================================================
 * THIS IS A HARD DELETE, AND THAT IS DELIBERATE.
 * ============================================================================
 *
 * The usual advice is to soft-delete: flip a flag, scramble the username, keep
 * the rows. That advice comes from products where the rows are worth money —
 * an invoice history that has to survive an audit, a payment that has to be
 * refundable. None of that applies here. There is no money, no invoice and no
 * legal reason to keep a play-money bet history against someone's name after
 * they have asked to be gone. Soft deletion in this product would just be a
 * quieter way of not deleting.
 *
 * It is also safe to do. Every table that references a user does so with
 * `on delete cascade` (sessions, bets, transactions, seed pairs, live-game
 * bets, chat, poker seats), so one `delete from users` takes the whole account
 * with it in a single statement. The ledger invariant — `users.balance` equals
 * the sum of that user's transactions — is per-user, so it holds trivially for
 * everyone who remains.
 *
 * The two things that survive on purpose:
 *
 *  - The AUDIT ROW below. `audit_log.actor_id` is `set null` and `target_id` is
 *    plain text, so the record that an account was deleted outlives the account
 *    — including the username, copied into `meta` so the entry still reads
 *    sensibly once the row it named is gone.
 *  - Past SWEEPSTAKES results, which store their winners as denormalised JSON.
 *    A draw that has already paid out is a historical fact about the house's
 *    books, not personal data hanging off a profile.
 */
export async function deleteAccount(formData: FormData): Promise<AccountState> {
  const user = await requireUser();

  const password = String(formData.get("password") ?? "");
  const confirm = String(formData.get("confirm") ?? "").trim();

  // Typing the name is not security — the password below is. It is here because
  // this button is irreversible and unlike every other one on the page, and a
  // misclick should not be able to reach the end of it.
  if (confirm.toLowerCase() !== user.username.toLowerCase()) {
    return { error: `Type ${user.displayName} exactly to confirm.` };
  }

  if (user.passwordHash) {
    limitPasswordCheck(user.id);
    if (!(await verifyPassword(password, user.passwordHash))) {
      return { error: "That password is not correct." };
    }
  }

  // An owner deleting themselves when they are the only one locks everybody out
  // of the panel permanently — the shell bootstrap (`npm run admin:grant`) is
  // the only way back in, and it needs a host login this person may not have.
  if (user.role === "owner") {
    const [{ owners }] = await db
      .select({ owners: sql<number>`count(*)::int` })
      .from(users)
      .where(eq(users.role, "owner"));

    if (owners <= 1) {
      return { error: "You are the last owner. Promote someone else before deleting this account." };
    }
  }

  // CHIPS ON A TABLE ARE NOT THE ACCOUNT'S TO TAKE WITH IT. A stack sitting in
  // front of five other players, or a bet in a crash round that has not busted
  // yet, belongs to a game in progress; deleting the row underneath it leaves
  // the realtime service holding a seat it can no longer pay out. Standing up
  // clears both in seconds, so refusing is a moment's inconvenience rather than
  // a wall.
  const [{ live }] = await db.execute<{ live: number }>(sql`
    select (
      (select count(*) from poker_seats where user_id = ${user.id})
      + (select count(*) from crash_bets cb
           join crash_rounds r on r.id = cb.round_id
          where cb.user_id = ${user.id} and r.ended_at is null)
      + (select count(*) from roulette_bets rb
          where rb.user_id = ${user.id} and rb.settled = false)
      + (select count(*) from blackjack_bets where user_id = ${user.id} and not settled)
    )::int as live
  `);

  if (live > 0) {
    return {
      error: "You are still in a live game. Stand up and let the round finish, then try again.",
    };
  }

  // Written BEFORE the delete: `actor_id` is `set null`, so ordering it the
  // other way round would produce a log entry with no author.
  await db.insert(auditLog).values({
    actorId: user.id,
    action: "account.delete",
    targetType: "user",
    targetId: user.id,
    meta: {
      username: user.displayName,
      role: user.role,
      balance: user.balance,
      totalWagered: user.totalWagered,
      self: true,
    },
  });

  await db.delete(users).where(eq(users.id, user.id));

  // After the row, so a failed delete does not leave a live account with a
  // missing profile picture.
  await deleteAvatar(user.avatarKey);
  await clearSavedBrowser(user.id);

  await destroySession();

  return { ok: "deleted" };
}
