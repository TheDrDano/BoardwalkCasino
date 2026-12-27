"use client";

import { useRouter } from "next/navigation";
import { useEffect } from "react";

import { ConfirmForm } from "@/components/confirm-form";
import { useSession } from "@/components/session";
import { Loading } from "@/components/ui";
import { useApi } from "@/lib/use-api";

/** Step two of signing up: the code from the email. */
export function ConfirmSignup() {
  const router = useRouter();
  const { user } = useSession();
  const { data, error } = useApi<{ pending: { email: string; username: string } | null }>(
    "/api/auth/signup",
  );

  useEffect(() => {
    if (user) router.replace("/");
    else if (data && !data.pending) router.replace("/register");
  }, [user, data, router]);

  if (!data?.pending) return <Loading error={error} />;

  return (
    <div className="mx-auto max-w-md px-3 py-10 sm:px-5">
      <h1 className="sign-text mb-1 text-3xl font-black text-coral">Check your email</h1>
      <p className="mb-6 text-sm leading-relaxed text-ink-soft">
        We sent a six-digit code to <strong className="text-ink">{data.pending.email}</strong>. Enter
        it to finish making <strong className="text-ink">{data.pending.username}</strong>.
      </p>
      <ConfirmForm email={data.pending.email} />
    </div>
  );
}
