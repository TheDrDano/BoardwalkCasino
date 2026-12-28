"use client";

import { useActionState, useEffect, useState } from "react";
import { useFormStatus } from "react-dom";

import { GoogleMark } from "@/components/icons";
import type { ProfileUser } from "@/components/profile";
import { Pill } from "@/components/page";
import { useSession } from "@/components/session";
import { Avatar, Button, Panel } from "@/components/ui";
import {
  changeAvatar,
  changeEmail,
  changePassword,
  changeUsername,
  deleteAccount,
  disconnectGoogle,
  type FormState,
} from "@/lib/actions";
import { MOTION_LABELS, MOTIONS, setMotion, useMotion } from "@/lib/motion";
import { setTheme, useTheme } from "@/lib/theme";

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

function Result({ state }: { state: FormState }) {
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

/** A form action that also refreshes the page's data once something was saved. */
function useSaved(
  action: (previous: FormState, form: FormData) => Promise<FormState>,
  onChange: () => void,
) {
  return useActionState<FormState, FormData>(async (previous, form) => {
    const next = await action(previous, form);
    if (next.ok) onChange();
    return next;
  }, {});
}

export function AccountSettings({ user, onChange }: { user: ProfileUser; onChange: () => void }) {
  const { username, email, avatarHue, avatarKey } = user;
  const { google } = useSession();
  const [nameState, nameAction] = useSaved(changeUsername, onChange);
  const [emailState, emailAction] = useSaved(changeEmail, onChange);
  const [passwordState, passwordAction] = useSaved(changePassword, onChange);
  const [avatarState, avatarAction] = useSaved(changeAvatar, onChange);
  const [googleState, googleAction] = useSaved(disconnectGoogle, onChange);

  return (
    <div className="gap-5 md:columns-2 xl:columns-3 [&>*]:mb-5 [&>*]:break-inside-avoid">
      {/* --------------------------------------------------------- avatar */}
      <form action={avatarAction} className="panel space-y-3 p-5">
        <h2 className="text-lg font-black text-ink">Profile picture</h2>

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

        <p className="text-xs leading-relaxed text-ink-soft">
          PNG, JPEG, GIF or WebP, up to 2 MB.
        </p>
        <Result state={avatarState} />
      </form>

      {/* ------------------------------------------------------- username */}
      <form action={nameAction} className="panel space-y-3 p-5">
        <label className="block">
          <span className="mb-3 block text-lg font-black text-ink">Username</span>
          <div className="flex gap-2">
            <input
              name="username"
              key={username}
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
        <p className="text-xs leading-relaxed text-ink-soft">
          3–20 characters: lowercase letters, numbers and underscore. You can change it once every
          30 days.
        </p>
        <Result state={nameState} />
      </form>

      {/* ---------------------------------------------------------- email */}
      <form action={emailAction} className="panel space-y-3 p-5">
        <label className="block">
          <span className="mb-3 block text-lg font-black text-ink">Email</span>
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
        <p className="text-xs leading-relaxed text-ink-soft">
          You can sign in with your username or your email.
        </p>
        <Result state={emailState} />
      </form>

      {/* ------------------------------------------------------- password */}
      <form action={passwordAction} className="panel space-y-3 p-5">
        <h2 className="text-lg font-black text-ink">Password</h2>
        {user.hasPassword ? (
          <input
            name="current"
            type="password"
            autoComplete="current-password"
            placeholder="Current password"
            required
            className="w-full rounded-xl border-2 border-line bg-sand/60 px-3 py-2 outline-none focus:border-sea"
          />
        ) : null}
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
          <Submit label={user.hasPassword ? "Update" : "Set"} />
        </div>
        <p className="text-xs leading-relaxed text-ink-soft">
          {user.hasPassword
            ? "Your other devices stay signed in."
            : "You sign in with Google now. With a password you can also use your username."}
        </p>
        <Result state={passwordState} />
      </form>

      {/* --------------------------------------------------------- google */}
      {google || user.hasGoogle ? (
        <div className="panel space-y-3 p-5">
          <h2 className="text-lg font-black text-ink">Google</h2>
          <div className="flex items-center justify-between gap-3">
            <span className="flex items-center gap-2 text-sm font-bold text-ink">
              <GoogleMark size={16} />
              {user.hasGoogle ? "Connected" : "Not connected"}
            </span>
            {user.hasGoogle ? (
              <form action={googleAction}>
                <Submit label="Disconnect" />
              </form>
            ) : (
              <a
                href="/api/auth/google"
                className="rounded-xl border-2 border-line bg-paper px-4 py-2 text-sm font-bold text-ink hover:border-line-strong hover:bg-mist"
              >
                Connect
              </a>
            )}
          </div>
          <Result state={googleState} />
        </div>
      ) : null}
      <LookSettings />
      <DeleteAccount username={username} hasPassword={user.hasPassword} />
    </div>
  );
}

/** Of this device, and not of the account. */
function LookSettings() {
  const theme = useTheme();
  const motion = useMotion();
  return (
    <Panel className="space-y-3 p-5">
      <h2 className="text-lg font-black text-ink">Look</h2>
      <div className="flex flex-wrap gap-2" role="group" aria-label="Day or night">
        <Pill current={theme === "day"} onClick={() => setTheme("day")}>
          Day
        </Pill>
        <Pill current={theme === "night"} onClick={() => setTheme("night")}>
          Night
        </Pill>
      </div>
      <p className="pt-1 text-sm font-bold text-ink">Animations</p>
      <div className="flex flex-wrap gap-2" role="group" aria-label="Animations">
        {MOTIONS.map((one) => (
          <Pill key={one} current={motion === one} onClick={() => setMotion(one)}>
            {MOTION_LABELS[one]}
          </Pill>
        ))}
      </div>
      <p className="text-xs leading-relaxed text-ink-soft">Only for this device.</p>
    </Panel>
  );
}

/**
 * Account deletion.
 *
 * Its own panel, the last one, collapsed by default. The rest of this
 * page is a list of small reversible edits; putting an irreversible one in the
 * same stack of forms — one more input, one more "Update" — is how it gets
 * pressed by someone who meant to change their password.
 */
function DeleteAccount({
  username,
  hasPassword,
}: {
  username: string;
  hasPassword: boolean;
}) {
  const [open, setOpen] = useState(false);
  const [state, action] = useActionState<FormState, FormData>(deleteAccount, {});

  // The account and its session are gone. A full load, so nothing of it stays on screen.
  useEffect(() => {
    if (state.ok === "deleted") location.href = "/";
  }, [state.ok]);

  return (
    <Panel className="space-y-3 border-berry/40 p-5">
      <h2 className="text-lg font-black text-berry-deep">Delete account</h2>

      {!open ? (
        <>
          <p className="text-xs leading-relaxed text-ink-soft">
            Removes your account and everything attached to it — balance, bet history, chat
            messages, profile picture and saved browser. It cannot be undone, and the name becomes available for
            someone else to take.
          </p>
          <Button type="button" variant="ghost" onClick={() => setOpen(true)} className="text-xs">
            Delete my account
          </Button>
        </>
      ) : (
        <form action={action} className="space-y-2">
          <p className="text-xs leading-relaxed text-ink-soft">
            This is permanent. Type <strong className="text-ink">{username}</strong>
            {hasPassword ? " and your password" : ""} to confirm.
          </p>
          <input
            name="confirm"
            autoComplete="off"
            placeholder={username}
            required
            className="w-full rounded-xl border-2 border-line bg-sand/60 px-3 py-2 outline-none focus:border-berry"
          />
          <div className="flex gap-2">
            {hasPassword ? (
              <input
                name="password"
                type="password"
                autoComplete="current-password"
                placeholder="Password"
                required
                className="min-w-0 flex-1 rounded-xl border-2 border-line bg-sand/60 px-3 py-2 outline-none focus:border-berry"
              />
            ) : null}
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
