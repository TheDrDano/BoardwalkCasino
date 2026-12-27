"use client";

import { useActionState, useState } from "react";

import { inputClass } from "@/components/admin/styles";
import { Button, Panel } from "@/components/ui";
import { cn } from "@/lib/utils";
import { operatorSignIn } from "@/server/operator-session";

export function OperatorLogin() {
  const [state, action, pending] = useActionState(operatorSignIn, {});
  // Kept here because React empties a form after it's sent, also when the password was wrong.
  const [username, setUsername] = useState("");
  return (
    <Panel className="w-full max-w-sm p-7">
      <h1 className="text-xl font-black text-ink">Boardwalk operator panel</h1>
      <p className="mt-1 text-sm text-ink-soft">For staff accounts.</p>
      <form action={action} className="mt-5 space-y-4">
        <label className="block">
          <span className="mb-1 block text-xs font-bold text-ink-soft">Username or email</span>
          <input
            name="username"
            value={username}
            onChange={(event) => setUsername(event.target.value)}
            autoComplete="username"
            required
            autoFocus
            className={cn(inputClass, "h-11 w-full")}
          />
        </label>
        <label className="block">
          <span className="mb-1 block text-xs font-bold text-ink-soft">Password</span>
          <input
            name="password"
            type="password"
            autoComplete="current-password"
            required
            className={cn(inputClass, "h-11 w-full")}
          />
        </label>
        {state.error ? (
          <p role="alert" className="text-sm font-bold text-berry-deep">
            {state.error}
          </p>
        ) : null}
        <Button type="submit" disabled={pending} className="w-full">
          {pending ? "Signing in…" : "Sign in"}
        </Button>
      </form>
    </Panel>
  );
}
