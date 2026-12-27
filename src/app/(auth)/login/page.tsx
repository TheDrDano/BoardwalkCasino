import type { Metadata } from "next";
import { redirect } from "next/navigation";

import { AuthForm } from "@/components/auth-form";
import { currentUser } from "@/server/auth";
import { isManageHost } from "@/server/host";

export const metadata: Metadata = { title: "Sign in" };
export const dynamic = "force-dynamic";

export default async function LoginPage() {
  if (await currentUser()) redirect("/");

  // On the operator hostname this is the staff door, not the casino's. Same
  // form, different framing — "Get free tokens" under an ops login is noise at
  // best and a wrong turn at worst.
  const operator = await isManageHost();

  return <AuthForm mode="login" operator={operator} />;
}
