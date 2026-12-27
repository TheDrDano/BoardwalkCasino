import "server-only";

import { createHash, randomBytes, randomInt, timingSafeEqual } from "node:crypto";

import { eq, sql } from "drizzle-orm";

import { db } from "@/db";
import { users, type User } from "@/db/schema";
import { env } from "@/lib/env";
import { createAccount, isUniqueViolation } from "@/server/auth";
import { emailBlocked, normaliseEmail } from "@/server/email-block";

/** Signing in with Google: OpenID Connect with a code, PKCE, a state and a nonce. */

const AUTH_ENDPOINT = "https://accounts.google.com/o/oauth2/v2/auth";
const TOKEN_ENDPOINT = process.env.GOOGLE_TOKEN_ENDPOINT ?? "https://oauth2.googleapis.com/token";
const ISSUERS = new Set(["https://accounts.google.com", "accounts.google.com"]);

/**
 * Holds one attempt between leaving for Google and coming back.
 *
 * `__Host-` makes the browser refuse it unless this exact hostname set it over HTTPS. That's
 * what stops another site under the same domain from planting an attempt of its own.
 */
export const GOOGLE_COOKIE = "__Host-casino_google";
export const GOOGLE_COOKIE_OPTIONS = {
  httpOnly: true,
  secure: true,
  sameSite: "lax",
  path: "/",
  maxAge: 600,
} as const;

export type Attempt = { state: string; nonce: string; verifier: string };

export class GoogleError extends Error {}

const redirectUri = () => `${env.appUrl}/api/auth/google/callback`;
const token = () => randomBytes(32).toString("base64url");

export function startAttempt(): { attempt: Attempt; url: string } {
  if (!env.google) throw new GoogleError("not configured");

  const attempt = { state: token(), nonce: token(), verifier: token() };
  const url = new URL(AUTH_ENDPOINT);
  url.search = new URLSearchParams({
    client_id: env.google.clientId,
    redirect_uri: redirectUri(),
    response_type: "code",
    scope: "openid email",
    state: attempt.state,
    nonce: attempt.nonce,
    code_challenge: createHash("sha256").update(attempt.verifier).digest("base64url"),
    code_challenge_method: "S256",
    prompt: "select_account",
  }).toString();

  return { attempt, url: url.toString() };
}

export function readAttempt(value: string | undefined): Attempt | null {
  try {
    const parsed = JSON.parse(Buffer.from(value ?? "", "base64url").toString("utf8"));
    const { state, nonce, verifier } = parsed;
    return [state, nonce, verifier].every((part) => typeof part === "string" && part.length === 43)
      ? { state, nonce, verifier }
      : null;
  } catch {
    return null;
  }
}

export const writeAttempt = (attempt: Attempt) =>
  Buffer.from(JSON.stringify(attempt)).toString("base64url");

export function stateMatches(expected: string, given: string | null): boolean {
  const a = Buffer.from(expected);
  const b = Buffer.from(given ?? "");
  return a.length === b.length && timingSafeEqual(a, b);
}

export type GoogleIdentity = { sub: string; email: string };

/** Trades the code for an identity. Error messages never contain the code or the token. */
export async function identify(code: string, attempt: Attempt): Promise<GoogleIdentity> {
  if (!env.google) throw new GoogleError("not configured");

  const response = await fetch(TOKEN_ENDPOINT, {
    method: "POST",
    headers: { "content-type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      code,
      code_verifier: attempt.verifier,
      client_id: env.google.clientId,
      client_secret: env.google.clientSecret,
      redirect_uri: redirectUri(),
      grant_type: "authorization_code",
    }),
    cache: "no-store",
    // Below OSapi's own 10 seconds, so the player gets our message and not "offline".
    signal: AbortSignal.timeout(8_000),
  });
  if (!response.ok) throw new GoogleError(`token endpoint returned ${response.status}`);

  const { id_token: idToken } = (await response.json()) as { id_token?: unknown };
  if (typeof idToken !== "string") throw new GoogleError("no id_token");
  return checkClaims(idToken, attempt.nonce, env.google.clientId);
}

/**
 * The signature isn't checked, on purpose: the token came straight from Google over TLS, and
 * OpenID Connect allows that (Core 3.1.3.7). Every claim still is.
 */
export function checkClaims(idToken: string, nonce: string, clientId: string): GoogleIdentity {
  let claims: Record<string, unknown>;
  try {
    claims = JSON.parse(Buffer.from(idToken.split(".")[1], "base64url").toString("utf8"));
  } catch {
    throw new GoogleError("id_token is not readable");
  }

  if (typeof claims.iss !== "string" || !ISSUERS.has(claims.iss)) throw new GoogleError("bad iss");
  if (claims.aud !== clientId) throw new GoogleError("bad aud");
  if (typeof claims.exp !== "number" || claims.exp * 1000 <= Date.now()) throw new GoogleError("expired");
  if (claims.nonce !== nonce) throw new GoogleError("bad nonce");
  if (claims.email_verified !== true) throw new GoogleError("email not verified");
  if (typeof claims.sub !== "string" || !claims.sub) throw new GoogleError("no sub");
  if (typeof claims.email !== "string" || !claims.email.includes("@")) throw new GoogleError("no email");

  return { sub: claims.sub, email: claims.email.toLowerCase() };
}

export type GoogleResult =
  | { kind: "signed-in"; user: User; created: boolean }
  | { kind: "linked" }
  | { kind: "refused"; reason: "email_taken" | "blocked" | "banned" | "linked_elsewhere" };

/** Whether another account uses this address, `+tag` or not. The same rule as signing up. */
async function emailTaken(email: string): Promise<boolean> {
  const [row] = await db
    .select({ id: users.id })
    .from(users)
    .where(sql`regexp_replace(lower(${users.email}), '\\+[^@]*', '') = ${normaliseEmail(email)}`)
    .limit(1);
  return Boolean(row);
}

/**
 * Turns a Google identity into a signed-in player.
 *
 * An existing account is only ever found by Google's own id. An account with the same EMAIL is
 * not connected by itself: anyone can type someone else's address into their profile, and
 * trusting that would hand them the real owner's sign-in. They sign in with their password once
 * and connect Google from their profile, which is the `current` case here.
 */
export async function signInWithGoogle(
  identity: GoogleIdentity,
  current: User | null,
): Promise<GoogleResult> {
  const [known] = await db.select().from(users).where(eq(users.googleSub, identity.sub)).limit(1);

  if (current) {
    if (known) {
      return known.id === current.id ? { kind: "linked" } : { kind: "refused", reason: "linked_elsewhere" };
    }
    try {
      await db.update(users).set({ googleSub: identity.sub }).where(eq(users.id, current.id));
    } catch (error) {
      if (isUniqueViolation(error)) return { kind: "refused", reason: "linked_elsewhere" };
      throw error;
    }
    return { kind: "linked" };
  }

  if (known) {
    return known.banned
      ? { kind: "refused", reason: "banned" }
      : { kind: "signed-in", user: known, created: false };
  }

  if (await emailBlocked(identity.email)) return { kind: "refused", reason: "blocked" };
  if (await emailTaken(identity.email)) return { kind: "refused", reason: "email_taken" };

  // A neutral name. Taking one from the Google profile would put someone's real name in chat
  // without asking. They're sent to their profile to pick their own.
  for (let attempt = 0; attempt < 8; attempt += 1) {
    const user = await createAccount({
      username: `player_${randomInt(10_000, 1_000_000)}`,
      email: identity.email,
      passwordHash: null,
      googleSub: identity.sub,
    });
    if (user) return { kind: "signed-in", user, created: true };
  }
  throw new Error("could not find a free username");
}
