"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useActionState, useEffect, useState, type ReactNode } from "react";
import { useFormStatus } from "react-dom";

import { GoogleMark } from "@/components/icons";
import { PierScene } from "@/components/play/pictures";
import { useSession } from "@/components/session";
import { Button, Panel } from "@/components/ui";
import { GOOGLE_ERRORS, signIn, startSignup, type FormState } from "@/lib/actions";
import { CREDITS_PER_CHIP, STARTING_BALANCE } from "@shared/chips.mjs";

function Submit({ label }: { label: string }) {
  const { pending } = useFormStatus();
  return (
    <Button type="submit" className="w-full py-3" disabled={pending}>
      {pending ? "One moment…" : label}
    </Button>
  );
}

/** Goes to the page a form says to go to, with the session read again first. */
export function useFollow(state: FormState) {
  const router = useRouter();
  const { refresh } = useSession();
  useEffect(() => {
    if (!state.next) return;
    void refresh().then(() => router.replace(state.next!));
  }, [state, refresh, router]);
}

export function AuthForm({ mode }: { mode: "login" | "register" }) {
  const { user, google } = useSession();
  const router = useRouter();
  const [state, formAction] = useActionState<FormState, FormData>(
    mode === "login" ? signIn : startSignup,
    {},
  );
  useFollow(state);

  // Kept here because React empties a form after it's sent, also when the password was wrong.
  const [username, setUsername] = useState("");
  const [email, setEmail] = useState("");

  // Already signed in: there's nothing to do here.
  useEffect(() => {
    if (user && !state.next) router.replace("/");
  }, [user, state.next, router]);

  // Why Google sent someone back here without signing them in.
  const [googleError, setGoogleError] = useState<string | null>(null);
  useEffect(() => {
    const code = new URLSearchParams(location.search).get("error");
    if (code) setGoogleError(GOOGLE_ERRORS[code] ?? null);
  }, []);

  const error = state.error ?? googleError;

  return (
    <AuthFrame>
        <h1 className="text-3xl font-black text-ink">
          {mode === "login" ? "Welcome back" : "Make an account"}
        </h1>
        <p className="mt-1.5 text-sm text-ink-soft">
          {mode === "login"
            ? "Your tokens are where you left them."
            : `You start with ${(STARTING_BALANCE / CREDITS_PER_CHIP).toLocaleString()} free tokens.`}
        </p>

        {google ? (
          <>
            {/* A plain link: the browser has to leave the site for Google. */}
            <a
              href="/api/auth/google"
              className="mt-6 flex w-full items-center justify-center gap-3 rounded-xl border-2 border-line bg-card px-4 py-3 text-sm font-bold text-navy transition-colors hover:border-line-strong"
            >
              <GoogleMark size={18} />
              Continue with Google
            </a>
            <p className="mt-5 flex items-center gap-3 text-xs font-bold text-ink-faint before:h-px before:flex-1 before:bg-line after:h-px after:flex-1 after:bg-line">
              or
            </p>
          </>
        ) : null}

        <form action={formAction} className="mt-5 space-y-4">
          <label className="block">
            <span className="mb-1.5 block text-sm font-bold text-ink">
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
              value={username}
              onChange={(event) => setUsername(event.target.value)}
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
              <span className="mt-1.5 block text-xs text-ink-soft">
                3–20 characters: lowercase letters, numbers, underscore.
              </span>
            ) : null}
          </label>

          <label className="block">
            <span className="mb-1.5 block text-sm font-bold text-ink">
              Password
            </span>
            <input
              name="password"
              type="password"
              autoComplete={mode === "login" ? "current-password" : "new-password"}
              required
              minLength={mode === "register" ? 8 : undefined}
              className="w-full rounded-xl border-2 border-line bg-sand/60 px-3 py-2.5 font-bold outline-none focus:border-sea"
            />
          </label>

          {mode === "register" ? (
            <label className="block">
              <span className="mb-1.5 block text-sm font-bold text-ink">
                Email
              </span>
              <input
                name="email"
                type="email"
                value={email}
                onChange={(event) => setEmail(event.target.value)}
                autoComplete="email"
                required
                maxLength={254}
                className="w-full rounded-xl border-2 border-line bg-sand/60 px-3 py-2.5 outline-none focus:border-sea"
              />
              <span className="mt-1.5 block text-xs text-ink-soft">
                We send a six-digit code to confirm it.
              </span>
            </label>
          ) : null}

          {error ? (
            <p
              role="alert"
              className="rounded-lg border border-berry/40 bg-berry-wash px-3 py-2 text-sm font-bold text-berry-deep"
            >
              {error}
            </p>
          ) : null}

          <Submit label={mode === "login" ? "Sign in" : "Create account"} />
        </form>

        <p className="mt-5 text-center text-sm text-ink-soft">
          {mode === "login" ? "No account yet? " : "Already have an account? "}
          <Link
            href={mode === "login" ? "/register" : "/login"}
            className="font-bold text-sea-deep hover:underline"
          >
            {mode === "login" ? "Make one" : "Sign in"}
          </Link>
        </p>

        <p className="mt-5 border-t border-line/60 pt-4 text-center text-xs leading-relaxed text-ink-soft">
          Tokens are free and have no value. They can&apos;t be bought or cashed out.
        </p>
    </AuthFrame>
  );
}

/** The pier on one side, and what you came for on the other. */
export function AuthFrame({ children }: { children: ReactNode }) {
  return (
    <div className="mx-auto flex min-h-[calc(100dvh-9rem)] max-w-5xl items-center px-3 py-6 sm:px-5">
      <Panel className="grid w-full overflow-hidden p-0 md:grid-cols-[1.05fr_1fr]">
        <div className="relative isolate min-h-36 max-md:border-b-2 md:border-r-2 border-line">
          <PierScene fireworks />
          <p className="absolute left-6 top-5 text-2xl font-black leading-tight text-ink md:left-8 md:top-8 md:text-4xl">
            Good to see
            <br />
            you on the pier.
          </p>
        </div>
        <div className="p-6 sm:p-9">{children}</div>
      </Panel>
    </div>
  );
}
