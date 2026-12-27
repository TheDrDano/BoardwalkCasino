"use client";

import Link from "next/link";
import { useActionState } from "react";
import { useFormStatus } from "react-dom";

import { signIn, type FormState } from "@/app/actions";
import { startSignup } from "@/server/signup";
import { Button, Panel } from "@/components/ui";
import { CREDITS_PER_CHIP, STARTING_BALANCE } from "@shared/chips.mjs";

function Submit({ label }: { label: string }) {
  const { pending } = useFormStatus();
  return (
    <Button type="submit" className="w-full py-3" disabled={pending}>
      {pending ? "One moment…" : label}
    </Button>
  );
}

export function AuthForm({
  mode,
  operator,
}: {
  mode: "login" | "register";
  /** Rendered on the operator hostname, which has no signup and no casino. */
  operator?: boolean;
}) {
  // Registering is step one of two: it creates NOTHING and sends a code. See
  // src/server/signup.ts.
  const action = mode === "login" ? signIn : startSignup;
  const [state, formAction] = useActionState<FormState, FormData>(action, {});

  return (
    <div className="mx-auto flex min-h-[70dvh] max-w-md items-center px-4 py-10">
      <Panel className="w-full p-7">
        <h1 className="sign-text text-2xl font-black text-coral">
          {operator ? "Operator sign-in" : mode === "login" ? "Welcome back" : "Come on in"}
        </h1>
        <p className="mt-1.5 text-sm text-ink-soft">
          {operator
            ? "BIG Studio operations. Staff accounts only."
            : mode === "login"
            ? "Your tokens are where you left them."
            : `${(STARTING_BALANCE / CREDITS_PER_CHIP).toLocaleString()} free tokens. No card, ever.`}
        </p>

        <form action={formAction} className="mt-6 space-y-4">
          <label className="block">
            <span className="mb-1.5 block text-[11px] font-bold uppercase tracking-wide text-ink-faint">
              {mode === "register" ? "Username" : "Username or email"}
            </span>
            {/*
              THE LENGTH CAP IS PER MODE, AND THAT MATTERS.

              Signup takes a username, which is 20 characters at most. Sign-in
              takes a username OR an email — and an email is routinely longer
              than 20. Leaving the signup cap on the sign-in field silently
              TRUNCATED what people typed: "daniel.chupp22@gmail.com" became
              "daniel.chupp22@gmail", which matches no account, and the form
              just said the password was wrong.

              254 is the practical maximum length of an email address.
            */}
            <input
              name="username"
              autoComplete="username"
              autoCapitalize="none"
              autoCorrect="off"
              spellCheck={false}
              required
              maxLength={mode === "register" ? 20 : 254}
              placeholder={mode === "register" ? undefined : "username or you@example.com"}
              className="w-full rounded-xl border-2 border-line bg-sand/60 px-3 py-2.5 font-bold outline-none focus:border-sea"
            />
            {mode === "register" ? (
              <span className="mt-1 block text-[11px] text-ink-faint">
                3–20 characters: lowercase letters, numbers, underscore.
              </span>
            ) : null}
          </label>

          <label className="block">
            <span className="mb-1.5 block text-[11px] font-bold uppercase tracking-wide text-ink-faint">
              Password
            </span>
            <input
              name="password"
              type="password"
              autoComplete={mode === "login" ? "current-password" : "new-password"}
              required
              minLength={mode === "register" ? 8 : undefined}
              className="w-full rounded-xl border border-line bg-sand/70 px-3 py-2.5 font-bold outline-none focus:border-sea/60"
            />
          </label>

          {mode === "register" ? (
            <label className="block">
              <span className="mb-1.5 block text-[11px] font-bold uppercase tracking-wide text-ink-faint">
                Email
              </span>
              <input
                name="email"
                type="email"
                autoComplete="email"
                required
                maxLength={254}
                className="w-full rounded-xl border border-line bg-sand/70 px-3 py-2.5 outline-none focus:border-sea/60"
              />
              {/* Required now. The barrier to making an account IS the
                  anti-abuse control for the cache, the draws and the level
                  unlocks — see the comment on the column. */}
              <span className="mt-1 block text-[11px] text-ink-faint">
                We send a six-digit code to confirm it. Used for that and for password resets,
                nothing else — no mail, ever.
              </span>
            </label>
          ) : null}

          {state.error ? (
            <p
              role="alert"
              className="rounded-lg border border-berry/40 bg-berry/10 px-3 py-2 text-sm font-bold text-berry"
            >
              {state.error}
            </p>
          ) : null}

          <Submit label={mode === "login" ? "Sign in" : "Create account"} />
        </form>

        {operator ? null : (
        <p className="mt-5 text-center text-sm text-ink-faint">
          {mode === "login" ? (
            <>
              No account?{" "}
              <Link href="/register" className="font-bold text-sea hover:underline">
                Get free tokens
              </Link>
            </>
          ) : (
            <>
              Already here?{" "}
              <Link href="/login" className="font-bold text-sea hover:underline">
                Sign in
              </Link>
            </>
          )}
        </p>
        )}

        {operator ? (
          <p className="mt-5 border-t-2 border-line pt-4 text-center text-[11px] leading-relaxed text-ink-faint">
            This session is scoped to this hostname only. Signing in here does not sign you in to
            the casino, and vice versa.
          </p>
        ) : (
        <p className="mt-5 border-t border-line/60 pt-4 text-center text-[11px] leading-relaxed text-ink-faint">
          BIG Studio is a simulation. Tokens are free, have no value, cannot be bought and cannot
          be cashed out. There is no payment processing anywhere in this product.
        </p>
        )}
      </Panel>
    </div>
  );
}
