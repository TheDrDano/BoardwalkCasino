"use client";

import { useActionState } from "react";
import { useFormStatus } from "react-dom";

import { Button, Panel } from "@/components/ui";
import { useFollow } from "@/components/auth-form";
import { cancelSignup, confirmSignup, resendSignupCode, type FormState } from "@/lib/actions";

function Submit() {
  const { pending } = useFormStatus();
  return (
    <Button type="submit" className="w-full py-3" disabled={pending}>
      {pending ? "Checking…" : "Create my account"}
    </Button>
  );
}

export function ConfirmForm({ email }: { email: string }) {
  const [state, action] = useActionState<FormState, FormData>(confirmSignup, {});
  const [resent, resendAction] = useActionState<FormState, FormData>(resendSignupCode, {});
  const [cancelled, cancelAction] = useActionState<FormState, FormData>(cancelSignup, {});
  useFollow(state);
  useFollow(cancelled);

  return (
    <Panel className="space-y-4">
      <form action={action} className="space-y-3">
        <input
          name="code"
          inputMode="numeric"
          autoComplete="one-time-code"
          maxLength={6}
          placeholder="000000"
          required
          autoFocus
          className="tnum w-full rounded-xl border-2 border-line bg-sand/60 px-3 py-3 text-center text-2xl font-black tracking-[0.4em] outline-none focus:border-sea"
        />
        <Submit />
      </form>

      {state.error ? (
        <p role="alert" className="text-xs font-bold text-berry">
          {state.error}
        </p>
      ) : null}

      <div className="space-y-2 border-t-2 border-line pt-3">
        <form action={resendAction}>
          <button type="submit" className="text-xs font-bold text-sea hover:underline">
            Send another code
          </button>
          {resent.error ? (
            <p className="mt-1 text-[11px] text-berry">{resent.error}</p>
          ) : resent.ok ? (
            <p className="mt-1 text-[11px] text-grass">{resent.ok}</p>
          ) : null}
        </form>

        <form action={cancelAction}>
          <button type="submit" className="text-[11px] font-bold text-ink-faint hover:text-ink">
            Use a different email
          </button>
        </form>
      </div>

      <p className="text-[11px] leading-relaxed text-ink-faint">
        Your account is made once the code is in. Nothing in {email} yet? Check your spam folder.
      </p>
    </Panel>
  );
}
