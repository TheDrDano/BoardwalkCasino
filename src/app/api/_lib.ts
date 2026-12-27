import { NextResponse } from "next/server";
import { ZodError } from "zod";

import { AuthError } from "@/server/auth";
import { PlayError } from "@/server/play";
import { InsufficientFunds } from "@/server/wallet";

/**
 * One error translator for every route.
 *
 * ============================================================================
 * KNOWN ERRORS BECOME MESSAGES. UNKNOWN ONES BECOME "something went wrong".
 * ============================================================================
 *
 * The four types below are things the CALLER did — signed out, cannot afford
 * it, sent nonsense, made an illegal move — and telling them exactly what
 * happened is the difference between a usable game and a button that fails
 * silently.
 *
 * Anything else is a bug on our side, and its message goes to the server log
 * rather than to the browser. A stack trace or a Postgres error in an API
 * response is how table names, column names and query shapes leak to whoever
 * is poking at the endpoints.
 */
export function apiError(error: unknown): NextResponse {
  if (error instanceof AuthError) {
    return NextResponse.json({ error: error.message }, { status: error.status });
  }

  if (error instanceof PlayError) {
    return NextResponse.json({ error: error.message }, { status: error.status });
  }

  if (error instanceof InsufficientFunds) {
    return NextResponse.json({ error: "Not enough chips." }, { status: 402 });
  }

  if (error instanceof ZodError) {
    return NextResponse.json(
      { error: "Invalid bet.", issues: error.issues.map((issue) => issue.message) },
      { status: 400 },
    );
  }

  console.error("[api] unhandled", error);
  return NextResponse.json({ error: "Something went wrong." }, { status: 500 });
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
