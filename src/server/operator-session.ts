"use server";

import { headers } from "next/headers";
import { redirect } from "next/navigation";

import type { FormState } from "@/lib/actions";
import { authenticate, createSession, destroySession, hasRole } from "@/server/auth";
import { forgiveSignIn, limitSignIn, TooManyTries } from "@/server/limits";

/** Signing in and out of the operator panel. Players do this through /api/auth instead. */
export async function operatorSignIn(_previous: FormState, form: FormData): Promise<FormState> {
  const username = String(form.get("username") ?? "");
  const password = String(form.get("password") ?? "");
  if (!username || !password) return { error: "Enter your username and password." };

  const from = await headers();
  try {
    limitSignIn(from, username);
  } catch (error) {
    if (error instanceof TooManyTries) return { error: "Too many tries. Wait a few minutes." };
    throw error;
  }

  // One answer for a wrong password and for an account that isn't staff, so this form can't be
  // used to find out which is which.
  const user = await authenticate(username, password);
  if (!user || user.banned || !hasRole(user, "mod")) {
    return { error: "Wrong username or password, or not a staff account." };
  }

  forgiveSignIn(from, username);
  await createSession(user.id);
  redirect("/manage");
}

export async function operatorSignOut() {
  await destroySession();
  redirect("/manage/login");
}
