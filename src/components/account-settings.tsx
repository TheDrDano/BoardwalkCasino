"use client";

import { useActionState, useEffect, useState } from "react";
import { useFormStatus } from "react-dom";
import { useRouter } from "next/navigation";

import {
  changeAvatar,
  changeEmail,
  changePassword,
  changeUsername,
  deleteAccount,
  type AccountState,
} from "@/server/account";
import { Avatar, Button, Panel } from "@/components/ui";

/**
 * Self-service account settings.
 *
 * Three independent forms rather than one big save button: they have different
 * validation, different failure modes and different consequences, and a single
 * form that changed your username and your password together would make an
 * error on one of them ambiguous about what actually happened.
 */

function Submit({ label }: { label: string }) {
  const { pending } = useFormStatus();
  return (
    <Button type="submit" variant="ghost" className="shrink-0" disabled={pending}>
      {pending ? "Saving…" : label}
    </Button>
  );
}

function Result({ state }: { state: AccountState }) {
  if (state.error) {
    return (
      <p role="alert" className="text-xs font-bold text-berry">
        {state.error}
      </p>
    );
  }
  if (state.ok) {
    return <p className="text-xs font-bold text-grass">{state.ok}</p>;
  }
  return null;
}

export function AccountSettings({
  username,
  email,
  avatarHue,
  avatarKey,
}: {
  username: string;
  email: string | null;
  avatarHue: number;
  avatarKey: string | null;
}) {
  const [nameState, nameAction] = useActionState<AccountState, FormData>(changeUsername, {});
  const [emailState, emailAction] = useActionState<AccountState, FormData>(changeEmail, {});
  const [passwordState, passwordAction] = useActionState<AccountState, FormData>(
    changePassword,
    {},
  );
  const [avatarState, avatarAction] = useActionState<AccountState, FormData>(changeAvatar, {});

  return (
    <Panel className="space-y-5">
      <h2 className="text-sm font-black uppercase tracking-wider text-ink-faint">Account</h2>

      {/* --------------------------------------------------------- avatar */}
      <form action={avatarAction} className="space-y-2">
        <span className="block text-[11px] font-bold uppercase tracking-wide text-ink-faint">
          Profile picture
        </span>

        <div className="flex items-center gap-3">
          <Avatar name={username} hue={avatarHue} avatarKey={avatarKey} size={56} />

          <div className="min-w-0 flex-1 space-y-2">
            {/* A plain file input rather than a styled drop zone: it works on
                every device, needs no JavaScript, and is the control people
                already know. */}
            <input
              type="file"
              name="avatar"
              accept="image/png,image/jpeg,image/gif,image/webp"
              className="block w-full text-xs text-ink-soft file:mr-3 file:rounded-lg file:border-2 file:border-line file:bg-paper file:px-3 file:py-1.5 file:text-xs file:font-bold file:text-ink hover:file:border-line-strong"
            />
            <div className="flex gap-2">
              <Submit label="Upload" />
              {avatarKey ? (
                <button
                  type="submit"
                  name="remove"
                  value="true"
                  className="rounded-xl border-2 border-line px-3 py-2 text-xs font-bold text-ink-faint hover:text-berry"
                >
                  Remove
                </button>
              ) : null}
            </div>
          </div>
        </div>

        <p className="text-[11px] text-ink-faint">
          PNG, JPEG, GIF or WebP, up to 2MB. The format is checked from the file itself, not its
          name — SVG is not accepted, because an SVG can carry scripts.
        </p>
        <Result state={avatarState} />
      </form>

      {/* ------------------------------------------------------- username */}
      <form action={nameAction} className="space-y-2 border-t-2 border-line pt-4">
        <label className="block">
          <span className="mb-1 block text-[11px] font-bold uppercase tracking-wide text-ink-faint">
            Username
          </span>
          <div className="flex gap-2">
            <input
              name="username"
              defaultValue={username}
              maxLength={20}
              autoCapitalize="none"
              className="min-w-0 flex-1 rounded-xl border-2 border-line bg-sand/60 px-3 py-2 font-bold outline-none focus:border-sea"
            />
            <Submit label="Change" />
          </div>
        </label>
        {/* Names sit next to messages in chat and at every poker seat, so free
            instant renaming is an impersonation tool. */}
        <p className="text-[11px] text-ink-faint">
          3–20 characters: lowercase letters, numbers and underscore. You can change it once every
          30 days.
        </p>
        <Result state={nameState} />
      </form>

      {/* ---------------------------------------------------------- email */}
      <form action={emailAction} className="space-y-2 border-t-2 border-line pt-4">
        <label className="block">
          <span className="mb-1 block text-[11px] font-bold uppercase tracking-wide text-ink-faint">
            Email
          </span>
          <div className="flex gap-2">
            <input
              name="email"
              type="email"
              defaultValue={email ?? ""}
              placeholder="Optional"
              className="min-w-0 flex-1 rounded-xl border-2 border-line bg-sand/60 px-3 py-2 outline-none focus:border-sea"
            />
            <Submit label="Save" />
          </div>
        </label>
        <p className="text-[11px] text-ink-faint">
          Optional. Add one and you can sign in with either your username or your email. Leave it
          blank to remove it — there is no verification mail and nothing here needs an address.
        </p>
        <Result state={emailState} />
      </form>

      {/* ------------------------------------------------------- password */}
      <form action={passwordAction} className="space-y-2 border-t-2 border-line pt-4">
        <span className="block text-[11px] font-bold uppercase tracking-wide text-ink-faint">
          Password
        </span>
        <input
          name="current"
          type="password"
          autoComplete="current-password"
          placeholder="Current password"
          required
          className="w-full rounded-xl border-2 border-line bg-sand/60 px-3 py-2 outline-none focus:border-sea"
        />
        <div className="flex gap-2">
          <input
            name="next"
            type="password"
            autoComplete="new-password"
            placeholder="New password"
            minLength={8}
            required
            className="min-w-0 flex-1 rounded-xl border-2 border-line bg-sand/60 px-3 py-2 outline-none focus:border-sea"
          />
          <Submit label="Update" />
        </div>
        <p className="text-[11px] text-ink-faint">
          Your other signed-in devices stay signed in.
        </p>
        <Result state={passwordState} />
      </form>
    </Panel>
  );
}

/**
 * Account deletion.
 *
 * Its own panel, below everything else, collapsed by default. The rest of this
 * page is a list of small reversible edits; putting an irreversible one in the
 * same stack of forms — one more input, one more "Update" — is how it gets
 * pressed by someone who meant to change their password.
 */
export function DeleteAccount({ username }: { username: string }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [state, action] = useActionState<AccountState, FormData>(deleteAccount, {});

  // The action has already destroyed the session by the time this runs, so the
  // page behind it is a signed-out one — leaving the player looking at their
  // own settings for an account that no longer exists.
  useEffect(() => {
    if (state.ok === "deleted") router.replace("/");
  }, [state.ok, router]);

  return (
    <Panel className="space-y-3 border-berry/40">
      <h2 className="text-sm font-black uppercase tracking-wider text-berry">Delete account</h2>

      {!open ? (
        <>
          <p className="text-xs leading-relaxed text-ink-soft">
            Removes your account and everything attached to it — balance, bet history, chat
            messages and profile picture. It cannot be undone, and the name becomes available for
            someone else to take.
          </p>
          <Button type="button" variant="ghost" onClick={() => setOpen(true)} className="text-xs">
            Delete my account
          </Button>
        </>
      ) : (
        <form action={action} className="space-y-2">
          <p className="text-xs leading-relaxed text-ink-soft">
            This is permanent. Type <strong className="text-ink">{username}</strong> and your
            password to confirm.
          </p>
          <input
            name="confirm"
            autoComplete="off"
            placeholder={username}
            required
            className="w-full rounded-xl border-2 border-line bg-sand/60 px-3 py-2 outline-none focus:border-berry"
          />
          <div className="flex gap-2">
            <input
              name="password"
              type="password"
              autoComplete="current-password"
              placeholder="Password"
              required
              className="min-w-0 flex-1 rounded-xl border-2 border-line bg-sand/60 px-3 py-2 outline-none focus:border-berry"
            />
            <DeleteSubmit />
          </div>
          <button
            type="button"
            onClick={() => setOpen(false)}
            className="text-[11px] font-bold text-ink-faint hover:text-ink"
          >
            Never mind
          </button>
          <Result state={state} />
        </form>
      )}
    </Panel>
  );
}

function DeleteSubmit() {
  const { pending } = useFormStatus();
  return (
    <button
      type="submit"
      disabled={pending}
      className="shrink-0 rounded-xl border-2 border-berry bg-berry-wash px-4 py-2 text-sm font-black text-berry disabled:opacity-60"
    >
      {pending ? "Deleting…" : "Delete"}
    </button>
  );
}
