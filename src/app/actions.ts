"use server";

import { redirect } from "next/navigation";

import { authenticate, createSession, destroySession } from "@/server/auth";

/**
 * Auth server actions.
 *
 * These are Server Actions rather than API routes so the forms work with
 * JavaScript disabled and there is no fetch wrapper to get wrong. That does
 * make them subject to Next's Origin check — see `allowedOrigins` in
 * next.config.ts, and the matching `X-Forwarded-Proto` in the Caddyfile. Both
 * are required behind the tunnel; without them every form here fails with an
 * error that appears in the server log and as nothing at all on screen.
 */

export type FormState = { error?: string };

export async function signIn(_previous: FormState, formData: FormData): Promise<FormState> {
  const username = String(formData.get("username") ?? "");
  const password = String(formData.get("password") ?? "");

  if (!username || !password) return { error: "Enter a username and password." };

  const user = await authenticate(username, password);

  // ONE MESSAGE FOR BOTH FAILURES. "No such user" versus "wrong password" turns
  // the login form into a way to find out who has an account here.
  if (!user) return { error: "Wrong username or password." };

  if (user.banned) return { error: user.banReason ?? "This account is suspended." };

  await createSession(user.id);
  redirect("/");
}

/**
 * Signing up is TWO steps now, and neither of them is here.
 *
 * `startSignup` writes a pending row and emails a code;
 * `confirmSignup` creates the account. Both live in src/server/signup.ts,
 * because the flow is a state machine over a holding table rather than a single
 * action, and splitting it across files would hide that.
 *
 * The account does not exist until the code comes back — see the note in the
 * migration for why the previous "create then redirect to /verify" version was
 * not actually a gate.
 */

export async function signOut() {
  await destroySession();
  redirect("/");
}
