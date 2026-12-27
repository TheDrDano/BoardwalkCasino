import "server-only";

import { createHash, randomBytes } from "node:crypto";

import bcrypt from "bcryptjs";
import { and, eq, gt } from "drizzle-orm";
import { cookies, headers } from "next/headers";
import { cache } from "react";

import { db } from "@/db";
import { seedPairs, sessions, transactions, users, type Role, type User } from "@/db/schema";
import { env } from "@/lib/env";
import { STARTING_BALANCE } from "@shared/chips.mjs";
import { newClientSeed, hashServerSeed, newServerSeed } from "@shared/fair.mjs";

const BCRYPT_ROUNDS = 12;

/* -------------------------------------------------------------------------- */
/* Passwords                                                                   */
/* -------------------------------------------------------------------------- */

export const hashPassword = (plain: string) => bcrypt.hash(plain, BCRYPT_ROUNDS);

/** Compared against when there is no password, so that takes as long as a wrong one. */
const NO_PASSWORD = "$2b$12$0000000000000000000000000000000000000000000000000000";

/** False when the account has no password, which is the case for one made with Google. */
export async function verifyPassword(plain: string, hash: string | null): Promise<boolean> {
  const matches = await bcrypt.compare(plain, hash ?? NO_PASSWORD);
  return hash !== null && matches;
}

/* -------------------------------------------------------------------------- */
/* Sessions                                                                    */
/* -------------------------------------------------------------------------- */

/**
 * The cookie carries a high-entropy token; the database stores only its digest.
 * Reading the sessions table therefore does not hand anyone a usable session —
 * which matters more here than in most products, because the realtime service
 * reads this same table to authenticate WebSocket connections.
 */
const digest = (token: string) => createHash("sha256").update(token).digest("hex");

export async function createSession(userId: string): Promise<void> {
  const token = randomBytes(32).toString("base64url");
  const expiresAt = new Date(Date.now() + env.sessionTtlDays * 86_400_000);

  const headerList = await headers();

  await db.insert(sessions).values({
    id: digest(token),
    userId,
    expiresAt,
    userAgent: headerList.get("user-agent")?.slice(0, 400) ?? null,
  });

  // `Secure` follows the SCHEME OF THIS REQUEST, not NODE_ENV.
  //
  // The casino is reachable two ways: https through Cloudflare and Caddy (which
  // sets X-Forwarded-Proto: https), and plain http on port 3030 on the LAN. A
  // hardcoded `secure: true` makes the browser silently discard the cookie on
  // the second path, so signing in appears to do nothing at all — the form
  // posts, the row is written, and the user lands back on the login page with
  // no error to explain it. Charter hit exactly this.
  const isHttps = headerList.get("x-forwarded-proto")?.split(",")[0]?.trim() === "https";

  const jar = await cookies();
  jar.set(env.sessionCookieName, token, {
    httpOnly: true,
    sameSite: "lax",
    secure: isHttps,
    path: "/",
    expires: expiresAt,
  });
}

export async function destroySession(): Promise<void> {
  const jar = await cookies();
  const token = jar.get(env.sessionCookieName)?.value;
  if (token) await db.delete(sessions).where(eq(sessions.id, digest(token)));
  jar.delete(env.sessionCookieName);
}

/**
 * The signed-in user, or null.
 *
 * `cache()` deduplicates this across a single render — a page that shows the
 * balance in the header, the nav and a bet panel would otherwise run three
 * identical queries.
 */
export const currentUser = cache(async (): Promise<User | null> => {
  const jar = await cookies();
  const token = jar.get(env.sessionCookieName)?.value;
  if (!token) return null;

  const rows = await db
    .select({ user: users })
    .from(sessions)
    .innerJoin(users, eq(sessions.userId, users.id))
    .where(and(eq(sessions.id, digest(token)), gt(sessions.expiresAt, new Date())))
    .limit(1);

  return rows[0]?.user ?? null;
});

/** Throws for signed-out callers. Routes turn that into a 401. */
export async function requireUser(): Promise<User> {
  const user = await currentUser();
  if (!user) throw new AuthError("Sign in first.", 401);
  // A banned account keeps its session but cannot act. Destroying the session
  // instead would just look like a bug to the person who was banned.
  if (user.banned) throw new AuthError(user.banReason ?? "This account is suspended.", 403);
  return user;
}

const RANK: Record<Role, number> = { player: 0, mod: 1, admin: 2, owner: 3 };

export function hasRole(user: User, minimum: Role): boolean {
  return RANK[user.role as Role] >= RANK[minimum];
}

/**
 * The operator boundary.
 *
 * `src/middleware.ts` decides which SURFACE a hostname shows; this decides who
 * may read across accounts. They are independent on purpose — a proxy
 * misconfiguration that routed the manage host's traffic to the wrong place
 * would still land here.
 */
export async function requireRole(minimum: Role): Promise<User> {
  const user = await requireUser();
  if (!hasRole(user, minimum)) throw new AuthError("insufficient role", 404);
  return user;
}

export class AuthError extends Error {
  constructor(
    message: string,
    readonly status: number,
  ) {
    super(message);
    this.name = "AuthError";
  }
}

/* -------------------------------------------------------------------------- */
/* Registration                                                                */
/* -------------------------------------------------------------------------- */

export const USERNAME_PATTERN = /^[a-z0-9_]{3,20}$/;

/**
 * What counts as an email address here.
 *
 * ============================================================================
 * ONE PATTERN, ONE PLACE. IT USED TO BE TWO, AND ONE OF THEM WAS BROKEN.
 * ============================================================================
 *
 * Sign-up and the account-settings page each carried their own copy. The
 * sign-up copy lost its backslashes on the way into the file, so `\s` became a
 * literal `s` and it read `[^@s]+@[^@s.]+.[^@s]+` — a pattern that rejects any
 * address with the letter S in the local part or the first domain label.
 * `bob@gmail.com` was accepted and `sam@gmail.com` was not, which is the kind of
 * bug nobody reports as "the S is broken"; they report that signing up does not
 * work, and only for some people.
 *
 * It was found because a real school domain, `@stu.bps-ok.org`, could not
 * register — `stu` has an S in it.
 *
 * SHAPE ONLY. This deliberately does not try to decide whether an inbox exists;
 * that is what the verification code is for, and every attempt to be clever
 * about the local part ends up rejecting real addresses. Multi-label domains
 * (`stu.bps-ok.org`), hyphens, plus-tags and dotted local parts all have to
 * pass, because they are all ordinary.
 */
export const EMAIL_PATTERN = /^[^\s@]+@[^\s@.]+(?:\.[^\s@.]+)+$/;

/** The practical maximum length of an address. */
export const EMAIL_MAX_LENGTH = 254;

/**
 * Names an account may not take.
 *
 * Chat shows usernames next to system messages, so "dealer" or "admin" in the
 * feed would be indistinguishable from the house talking. Blocking them at
 * signup is cheaper than moderating the consequences.
 */
export const RESERVED_USERNAMES = new Set([
  "admin",
  "administrator",
  "dealer",
  "house",
  "casino",
  "system",
  "mod",
  "moderator",
  "support",
  "staff",
  "owner",
  "boardwalk",
  "otm",
  "bot",
  "null",
  "undefined",
]);

/** A stable hue per name, so a player keeps the same colour without storing an image. */
const hueFor = (username: string) =>
  Number.parseInt(createHash("sha256").update(username).digest("hex").slice(0, 4), 16) % 360;

/**
 * Creates an account: the user, the opening balance, its ledger row and the first seed pair.
 *
 * All four or none. Someone without a seed pair can't bet, and a balance without a ledger row
 * breaks reconciliation from the first day.
 *
 * @returns null when the username, the email or the Google account is taken
 */
export async function createAccount(input: {
  username: string;
  email: string;
  /** Null for an account made with Google. */
  passwordHash: string | null;
  googleSub?: string;
}): Promise<User | null> {
  const username = input.username.trim().toLowerCase();

  try {
    return await db.transaction(async (tx) => {
      const [created] = await tx
        .insert(users)
        .values({
          username,
          displayName: input.username.trim(),
          email: input.email.trim().toLowerCase(),
          // Proven either way: with the emailed code, or by Google.
          emailVerifiedAt: new Date(),
          passwordHash: input.passwordHash,
          googleSub: input.googleSub ?? null,
          balance: STARTING_BALANCE,
          avatarHue: hueFor(username),
        })
        .returning();

      await tx.insert(transactions).values({
        userId: created.id,
        kind: "signup",
        amount: STARTING_BALANCE,
        balanceAfter: STARTING_BALANCE,
        note: "Welcome bonus",
      });

      const serverSeed = newServerSeed();
      await tx.insert(seedPairs).values({
        userId: created.id,
        serverSeed,
        serverSeedHash: hashServerSeed(serverSeed),
        clientSeed: newClientSeed(),
      });

      return created;
    });
  } catch (error) {
    if (isUniqueViolation(error)) return null;
    throw error;
  }
}

/** Postgres refused a duplicate. Drizzle wraps the driver's error, so both are checked. */
export function isUniqueViolation(error: unknown): boolean {
  const e = error as { code?: string; cause?: { code?: string } } | null;
  return e?.code === "23505" || e?.cause?.code === "23505";
}

/**
 * Signs in with EITHER a username or an email address.
 *
 * ============================================================================
 * THE FIELD IS ONE BOX, AND WHICH ONE YOU TYPED IS INFERRED, NOT ASKED.
 * ============================================================================
 *
 * Two separate fields, or a "sign in with" toggle, makes the user remember
 * which identifier they registered with — which is exactly the thing they have
 * forgotten by the time they are on the login page. An "@" is an unambiguous
 * signal, and usernames cannot contain one (see USERNAME_PATTERN), so the two
 * namespaces can never collide.
 *
 * Email is optional at signup, so plenty of accounts have no address at all.
 * Those simply never match the email branch.
 */
export async function authenticate(identifier: string, password: string): Promise<User | null> {
  const value = identifier.trim().toLowerCase();

  const [user] = await db
    .select()
    .from(users)
    .where(value.includes("@") ? eq(users.email, value) : eq(users.username, value))
    .limit(1);

  // Checked for a missing account too, so it takes the same time as a wrong password and the
  // login form can't be used to find out who has an account here.
  const ok = await verifyPassword(password, user?.passwordHash ?? null);
  return ok ? user : null;
}
