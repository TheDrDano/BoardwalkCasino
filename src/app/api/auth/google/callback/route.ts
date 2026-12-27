import { cookies } from "next/headers";
import { NextResponse } from "next/server";

import { route } from "@/app/api/_lib";
import { env } from "@/lib/env";
import { createSession, currentUser } from "@/server/auth";
import {
  GOOGLE_COOKIE,
  GOOGLE_COOKIE_OPTIONS,
  identify,
  readAttempt,
  signInWithGoogle,
  stateMatches,
} from "@/server/google";
import { googleAllowed } from "@/server/limits";

export const dynamic = "force-dynamic";

/** Google sends the browser back here. Always answers with a page, never with JSON. */
export const GET = route(async (request) => {
  const go = (path: string) => {
    const response = NextResponse.redirect(`${env.appUrl}${path}`);
    // One use only, however this ends.
    response.cookies.set(GOOGLE_COOKIE, "", { ...GOOGLE_COOKIE_OPTIONS, maxAge: 0 });
    response.headers.set("Cache-Control", "no-store");
    return response;
  };

  if (!googleAllowed(request.headers)) return go("/login?error=google_busy");

  const params = new URL(request.url).searchParams;
  const attempt = readAttempt((await cookies()).get(GOOGLE_COOKIE)?.value);
  if (!attempt || !stateMatches(attempt.state, params.get("state"))) {
    return go("/login?error=google_expired");
  }

  const code = params.get("code");
  if (!code) return go("/login?error=google_cancelled");

  let identity;
  try {
    identity = await identify(code, attempt);
  } catch (error) {
    // Only what went wrong. The code and the token never go in the log.
    console.error("[google]", error instanceof Error ? error.message : "failed");
    return go("/login?error=google_failed");
  }

  const current = await currentUser();
  const result = await signInWithGoogle(identity, current);
  if (result.kind === "refused") {
    return go(`${current ? "/me" : "/login"}?error=google_${result.reason}`);
  }
  if (result.kind === "linked") return go("/me?google=connected");

  await createSession(result.user.id);
  return go(result.created ? "/me?welcome=1" : "/");
});
