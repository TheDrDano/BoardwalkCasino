import "server-only";

import { eq } from "drizzle-orm";
import { revalidatePath } from "next/cache";

import { db } from "@/db";
import { auditLog, users, type Role, type User } from "@/db/schema";
import { AuthError, requireRole } from "@/server/auth";
import { InsufficientFunds } from "@/server/wallet";

/** What a panel form gets back, and shows under its button. */
export type ActionState = { ok?: string; error?: string };

/** Why something wasn't done, in words for the operator. */
export class Refused extends Error {}

/**
 * Wraps every operator action.
 *
 * An action is a POST that anyone can send, whatever the page showed them. So the role is
 * checked here on every call, and the panel hiding a button is only a courtesy.
 *
 * `run` returns the sentence to show when it worked.
 */
export function operatorAction(
  minimum: Role,
  run: (actor: User, form: FormData) => Promise<string>,
) {
  return async (_previous: ActionState, form: FormData): Promise<ActionState> => {
    try {
      const ok = await run(await requireRole(minimum), form);
      revalidatePath("/manage", "layout");
      return { ok };
    } catch (error) {
      if (error instanceof Refused) return { error: error.message };
      if (error instanceof AuthError) return { error: "You can't do that, or you were signed out." };
      if (error instanceof InsufficientFunds) return { error: "Their balance just changed. Try again." };
      console.error("[panel] action failed", error);
      return { error: "Something went wrong. Nothing was changed." };
    }
  };
}

export async function record(
  actor: User,
  action: string,
  target: { type: string; id: string } | null,
  meta: Record<string, unknown> = {},
) {
  await db.insert(auditLog).values({
    actorId: actor.id,
    action,
    targetType: target?.type ?? null,
    targetId: target?.id ?? null,
    meta,
  });
}

export const text = (form: FormData, name: string, max = 200) =>
  String(form.get(name) ?? "").trim().slice(0, max);

const RANK: Record<string, number> = { player: 0, mod: 1, admin: 2, owner: 3 };

/** The player a form is about. Refuses yourself and anyone with the same rank or a higher one. */
export async function targetBelow(actor: User, form: FormData): Promise<User> {
  const user = await target(form);
  if (user.id === actor.id) throw new Refused("You can't do this to your own account.");
  if (RANK[user.role] >= RANK[actor.role]) {
    throw new Refused(`${user.displayName} is ${user.role}, so you can't do this to them.`);
  }
  return user;
}

export async function target(form: FormData): Promise<User> {
  const [user] = await db.select().from(users).where(eq(users.id, text(form, "userId"))).limit(1);
  if (!user) throw new Refused("That account doesn't exist anymore.");
  return user;
}
