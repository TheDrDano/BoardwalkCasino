import "server-only";

import { randomInt } from "node:crypto";

import { eq, lt, or, sql } from "drizzle-orm";
import { cookies } from "next/headers";

import { db } from "@/db";
import { pendingSignups, users } from "@/db/schema";
import {
  createSession,
  EMAIL_MAX_LENGTH,
  EMAIL_PATTERN,
  createAccount,
  hashPassword,
  RESERVED_USERNAMES,
  USERNAME_PATTERN,
} from "@/server/auth";
import { emailBlocked, normaliseEmail } from "@/server/email-block";
import { mailConfigured, send, signupCodeEmail } from "@/server/mail";

/**
 * Signing up, in two steps, with no account in between.
 *
 * ============================================================================
 * STEP ONE CREATES NOTHING. STEP TWO CREATES EVERYTHING.
 * ============================================================================
 *
 * The name, the address and a hash of the password go into `pending_signups`
 * and a code goes to the inbox. No user row, no session, no balance, no ledger
 * — so there is no half-made account for anything to leak through, and nothing
 * to "get around" by skipping a redirect.
 *
 * The cookie below carries only the id of that pending row. It is not a
 * session and grants nothing: worst case somebody with it can type codes at
 * one signup attempt, which is what the try counter is for.
 */

const PENDING_COOKIE = "casino_signup";
const CODE_TTL_MS = 60 * 60 * 1000;
const MAX_TRIES = 6;
const RESEND_COOLDOWN_MS = 60 * 1000;

/** What the forms get back. `next` is the page to go to once it worked. */
export type SignupState = { error?: string; ok?: string; email?: string; next?: string };

function newCode(): string {
  return String(randomInt(0, 1_000_000)).padStart(6, "0");
}

/** Expired attempts are rubbish. Cleared opportunistically, so there is no job. */
async function sweepExpired() {
  await db.delete(pendingSignups).where(lt(pendingSignups.expiresAt, sql`now()`)).catch(() => {});
}

/* -------------------------------------------------------------------------- */
/* Step one                                                                    */
/* -------------------------------------------------------------------------- */

export async function startSignup(formData: FormData): Promise<SignupState> {
  await sweepExpired();

  const username = String(formData.get("username") ?? "").trim().toLowerCase();
  const password = String(formData.get("password") ?? "");
  const email = String(formData.get("email") ?? "").trim().toLowerCase();

  if (!USERNAME_PATTERN.test(username)) {
    return { error: "Username must be 3-20 characters: lowercase letters, numbers, underscore." };
  }
  if (RESERVED_USERNAMES.has(username)) return { error: "That username is reserved." };
  if (password.length < 8) return { error: "Password must be at least 8 characters." };
  if (!email) return { error: "An email address is required." };
  if (email.length > EMAIL_MAX_LENGTH || !EMAIL_PATTERN.test(email)) {
    return { error: "That does not look like an email address." };
  }

  // BLOCKED ADDRESSES CANNOT START A SIGNUP AT ALL.
  //
  // Checked here rather than at the confirm step so nothing is created, no code
  // is sent, and the person is told immediately — a code that arrives and then
  // fails at the end is worse for everyone, including the operator who has to
  // explain it.
  const blocked = await emailBlocked(email);
  if (blocked) {
    return { error: "That email address cannot be used to sign up." };
  }

  // Taken by a REAL account is final. Taken by another pending attempt is not —
  // that row is replaced below, because the common case is somebody starting
  // again after losing the first code.
  // Matched on the NORMALISED address as well, so `someone+2@` cannot make a
  // second account alongside `someone@`.
  const normalised = normaliseEmail(email);

  const [claimed] = await db
    .select({ username: users.username, email: users.email })
    .from(users)
    .where(
      or(
        eq(users.username, username),
        eq(users.email, email),
        sql`regexp_replace(lower(${users.email}), '\\+[^@]*', '') = ${normalised}`,
      ),
    )
    .limit(1);

  if (claimed) {
    return claimed.username === username
      ? { error: "That username is taken." }
      : { error: "There is already an account with that email." };
  }

  const passwordHash = await hashPassword(password);
  const code = newCode();
  const expiresAt = new Date(Date.now() + CODE_TTL_MS);

  // Replace any previous attempt from this address OR this name, so restarting
  // is always allowed and never collides with the unique indexes.
  await db
    .delete(pendingSignups)
    .where(or(eq(pendingSignups.email, email), eq(pendingSignups.username, username)));

  const [pending] = await db
    .insert(pendingSignups)
    .values({ username, email, passwordHash, code, expiresAt })
    .returning({ id: pendingSignups.id });

  const message = signupCodeEmail(code, username);
  const sent = await send(email, message.subject, message.text, message.html);
  // Without email set up, the code is in the log, and that's how you try this at home.
  if (!sent.delivered && mailConfigured()) {
    return { error: "We couldn't send you a code just now. Nothing was made. Try again later." };
  }

  const jar = await cookies();
  jar.set(PENDING_COOKIE, pending.id, {
    httpOnly: true,
    sameSite: "lax",
    secure: true,
    path: "/",
    maxAge: Math.floor(CODE_TTL_MS / 1000),
  });

  return { next: "/register/confirm" };
}

/* -------------------------------------------------------------------------- */
/* Step two                                                                    */
/* -------------------------------------------------------------------------- */

/** The attempt this browser is part-way through, if any. */
export async function pendingSignup() {
  const jar = await cookies();
  const id = jar.get(PENDING_COOKIE)?.value;
  if (!id) return null;

  const [row] = await db
    .select({
      id: pendingSignups.id,
      email: pendingSignups.email,
      username: pendingSignups.username,
      sentAt: pendingSignups.sentAt,
      expiresAt: pendingSignups.expiresAt,
    })
    .from(pendingSignups)
    .where(eq(pendingSignups.id, id))
    .limit(1);

  if (!row || row.expiresAt.getTime() < Date.now()) return null;
  return row;
}

export async function confirmSignup(formData: FormData): Promise<SignupState> {
  const jar = await cookies();
  const id = jar.get(PENDING_COOKIE)?.value;
  if (!id) return { error: "That signup has expired. Start again." };

  const entered = String(formData.get("code") ?? "").replace(/\D/g, "");
  if (entered.length !== 6) return { error: "Enter the six digits from the email." };

  const [pending] = await db
    .select()
    .from(pendingSignups)
    .where(eq(pendingSignups.id, id))
    .limit(1);

  if (!pending || pending.expiresAt.getTime() < Date.now()) {
    return { error: "That signup has expired. Start again." };
  }

  // BOUNDED GUESSES. A million combinations sounds like plenty until somebody
  // scripts it; counting tries is what makes six digits adequate.
  if (pending.tries >= MAX_TRIES) {
    return { error: "Too many wrong codes. Ask for a new one." };
  }

  if (entered !== pending.code) {
    await db
      .update(pendingSignups)
      .set({ tries: sql`${pendingSignups.tries} + 1` })
      .where(eq(pendingSignups.id, id));

    return {
      error: `That is not the code. ${MAX_TRIES - pending.tries - 1} tries left.`,
      email: pending.email,
    };
  }

  // NOW the account exists. The name could have been taken while this attempt
  // was open, so this can still fail — and it fails here, where it can be
  // explained, rather than silently.
  const user = await createAccount({
    username: pending.username,
    passwordHash: pending.passwordHash,
    email: pending.email,
  });

  if (!user) {
    return { error: "That username or email was taken while you were confirming. Start again." };
  }

  await db.delete(pendingSignups).where(eq(pendingSignups.id, id));
  jar.delete(PENDING_COOKIE);

  await createSession(user.id);
  return { next: "/" };
}

export async function resendSignupCode(): Promise<SignupState> {
  const pending = await pendingSignup();
  if (!pending) return { error: "That signup has expired. Start again." };

  if (Date.now() - pending.sentAt.getTime() < RESEND_COOLDOWN_MS) {
    return { error: "A code was just sent. Wait a minute before asking for another." };
  }

  const code = newCode();
  await db
    .update(pendingSignups)
    .set({ code, sentAt: new Date(), tries: 0 })
    .where(eq(pendingSignups.id, pending.id));

  const message = signupCodeEmail(code, pending.username);
  const result = await send(pending.email, message.subject, message.text, message.html);

  return result.delivered
    ? { ok: `Sent to ${pending.email}.`, email: pending.email }
    : { error: "The code could not be sent just now. Try again in a moment.", email: pending.email };
}

/** Abandons the attempt, so somebody can start over with a different address. */
export async function cancelSignup() {
  const jar = await cookies();
  const id = jar.get(PENDING_COOKIE)?.value;

  if (id) await db.delete(pendingSignups).where(eq(pendingSignups.id, id)).catch(() => {});
  jar.delete(PENDING_COOKIE);
}
