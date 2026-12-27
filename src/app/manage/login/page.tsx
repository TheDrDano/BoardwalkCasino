import { redirect } from "next/navigation";

import { OperatorLogin } from "@/components/admin/login-form";
import { currentUser, hasRole } from "@/server/auth";

export const metadata = { title: "Sign in" };
export const dynamic = "force-dynamic";

export default async function LoginPage() {
  const user = await currentUser();
  if (user && !user.banned && hasRole(user, "mod")) redirect("/manage");

  return (
    <main className="flex min-h-[calc(100dvh-4rem)] items-center justify-center px-4">
      <OperatorLogin />
    </main>
  );
}
