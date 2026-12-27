import type { Metadata } from "next";
import { redirect } from "next/navigation";

import { ConfirmForm } from "@/components/confirm-form";
import { currentUser } from "@/server/auth";
import { pendingSignup } from "@/server/signup";

export const metadata: Metadata = { title: "Confirm your email" };
export const dynamic = "force-dynamic";

/**
 * Step two of signing up.
 *
 * ============================================================================
 * PART OF ONBOARDING, NOT A GATE BOLTED ONTO THE SITE.
 * ============================================================================
 *
 * The previous version created the account, let somebody in, and then bounced
 * them here from every page. This is a step in a flow instead: /register sends
 * a code and lands here, and there is nothing to leave early FROM, because
 * nothing has been created yet.
 */
export default async function ConfirmPage() {
  // Already signed in? Then this step is behind them.
  if (await currentUser()) redirect("/");

  const pending = await pendingSignup();
  if (!pending) redirect("/register");

  return (
    <div className="mx-auto max-w-md px-3 py-10 sm:px-5">
      <p className="mb-2 text-[11px] font-black uppercase tracking-[0.18em] text-ink-faint">
        Step 2 of 2
      </p>
      <h1 className="sign-text mb-1 text-3xl font-black text-coral">Check your email</h1>
      <p className="mb-6 text-sm leading-relaxed text-ink-soft">
        We sent a six-digit code to <strong className="text-ink">{pending.email}</strong>. Enter it
        to finish creating <strong className="text-ink">{pending.username}</strong>.
      </p>

      <ConfirmForm email={pending.email} />
    </div>
  );
}
