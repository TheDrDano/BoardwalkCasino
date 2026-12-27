import "server-only";

import { redirect, notFound } from "next/navigation";

import type { Role, User } from "@/db/schema";
import { currentUser, hasRole } from "@/server/auth";

/**
 * The check at the top of every panel page.
 *
 * Not only in the layout: Next renders a layout and its page at the same time, so a check there
 * wouldn't stop the page from running. Not requireRole() either, which throws. That's right for
 * an API route, but here it would end up as a crash in the log on every signed-out visit.
 */
export async function requireOperator(minimum: Role = "mod"): Promise<User> {
  const user = await currentUser();
  if (!user || user.banned || !hasRole(user, "mod")) redirect("/manage/login");
  if (!hasRole(user, minimum)) notFound();
  return user;
}
