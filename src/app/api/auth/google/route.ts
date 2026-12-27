import { NextResponse } from "next/server";

import { route } from "@/app/api/_lib";
import { env } from "@/lib/env";
import { disconnectGoogle } from "@/server/account";
import { GOOGLE_COOKIE, GOOGLE_COOKIE_OPTIONS, startAttempt, writeAttempt } from "@/server/google";
import { googleAllowed } from "@/server/limits";

export const dynamic = "force-dynamic";

/** Sends the browser to Google. When already signed in, it connects Google to that account. */
export const GET = route(async (request) => {
  if (!env.google) return NextResponse.redirect(`${env.appUrl}/login?error=google_off`);
  if (!googleAllowed(request.headers)) {
    return NextResponse.redirect(`${env.appUrl}/login?error=google_busy`);
  }

  const { attempt, url } = startAttempt();
  const response = NextResponse.redirect(url);
  response.cookies.set(GOOGLE_COOKIE, writeAttempt(attempt), GOOGLE_COOKIE_OPTIONS);
  response.headers.set("Cache-Control", "no-store");
  return response;
});

export const DELETE = route(async () => disconnectGoogle());
