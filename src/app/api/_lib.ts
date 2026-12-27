import { NextResponse } from "next/server";
import { ZodError } from "zod";

import { env } from "@/lib/env";
import { AuthError } from "@/server/auth";
import { TooManyTries } from "@/server/limits";
import { PlayError } from "@/server/play";
import { InsufficientFunds, SeedsInUse } from "@/server/wallet";
import { GAMES_BY_KEY } from "@/lib/games";

/**
 * Turns an error into an answer.
 *
 * What the caller did wrong gets a sentence they can act on. Anything else is a bug on this
 * side: it goes to the log, because a Postgres error in a response tells whoever is poking at
 * the API what the tables are called.
 */
export function apiError(error: unknown): NextResponse {
  const answer = (message: string, status: number, headers?: Record<string, string>) =>
    NextResponse.json({ error: message }, { status, headers });

  if (error instanceof AuthError || error instanceof PlayError) {
    return answer(error.message, error.status);
  }
  if (error instanceof InsufficientFunds) return answer("You don't have enough tokens.", 402);
  if (error instanceof SeedsInUse) {
    return answer(
      error.game
        ? `Finish your open round of ${GAMES_BY_KEY[error.game]?.name ?? error.game} first.`
        : "Your seeds just changed. Try again.",
      409,
    );
  }
  if (error instanceof TooManyTries) {
    const minutes = Math.ceil(error.retryAfter / 60);
    return answer(
      `Too many tries. Wait ${minutes === 1 ? "a minute" : `${minutes} minutes`} and try again.`,
      429,
      { "Retry-After": String(error.retryAfter) },
    );
  }
  if (error instanceof ZodError) return answer("That isn't a valid bet.", 400);

  console.error("[api] unhandled", error);
  return answer("Something went wrong.", 500);
}

/** Parses a JSON body, tolerating an empty one. */
export async function readJson(request: Request): Promise<unknown> {
  try {
    const text = await request.text();
    return text ? JSON.parse(text) : {};
  } catch {
    return {};
  }
}

const ALLOWED_ORIGINS = new Set([
  new URL(env.appUrl).origin,
  `https://${env.manageHost}`,
  ...(process.env.CASINO_ALLOWED_ORIGINS ?? "").split(",").map((origin) => origin.trim()).filter(Boolean),
]);

/**
 * Refuses a change that another website asked for.
 *
 * A browser always says which site a POST came from. The Worker on Cloudflare has already
 * checked it and leaves it out, so a missing one is fine; the session cookie is SameSite=Lax
 * and isn't sent along from elsewhere in the first place.
 */
export function assertSameOrigin(request: Request) {
  if (request.method === "GET" || request.method === "HEAD") return;
  const origin = request.headers.get("origin");
  if (origin && !ALLOWED_ORIGINS.has(origin)) throw new AuthError("Wrong origin.", 403);
}

/**
 * Wraps every route the website calls: the origin check, one error format, and no caching.
 * Return a plain object for JSON, or a Response to stay in charge of it.
 */
export function route<Context>(run: (request: Request, context: Context) => Promise<unknown>) {
  return async (request: Request, context: Context): Promise<Response> => {
    try {
      assertSameOrigin(request);
      const result = await run(request, context);
      if (result instanceof Response) return result;
      return NextResponse.json(result, { headers: { "Cache-Control": "no-store" } });
    } catch (error) {
      return apiError(error);
    }
  };
}
