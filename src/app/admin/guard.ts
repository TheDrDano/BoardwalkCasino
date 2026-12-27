import "server-only";

import { notFound } from "next/navigation";

import { currentUser, hasRole } from "@/server/auth";
import type { Role, User } from "@/db/schema";

/**
 * The per-page operator check.
 *
 * ============================================================================
 * WHY NOT JUST `requireRole()`?
 * ============================================================================
 *
 * `requireRole` THROWS an AuthError, which is right for an API route — the
 * handler catches it and returns a status. In a Server Component it is wrong:
 * Next renders the layout and the page concurrently, so the layout's polite
 * "Nothing here" does not stop the page from rendering, and the page's throw
 * becomes an unhandled error. The visible result was a working-looking panel
 * with `⨯ Error [AuthError]: not signed in` filling the container log on every
 * signed-out visit, one bad boundary away from a 500 instead of a 404.
 *
 * `notFound()` is a control-flow signal rather than an error: Next unwinds to
 * the nearest not-found boundary, logs nothing, and returns a real 404.
 *
 * The check itself is unchanged and still runs on EVERY admin page. The layout
 * decides what the visitor sees; this decides whether the page runs at all, and
 * `src/server/admin.ts` re-checks on every action because a Server Action is a
 * POST endpoint that never rendered a page.
 */
export async function requireOperator(minimum: Role = "mod"): Promise<User> {
  const user = await currentUser();

  // A signed-out visitor and an under-privileged one get the same 404. Neither
  // learns that an operator panel exists at this address.
  if (!user || user.banned || !hasRole(user, minimum)) notFound();

  return user;
}
