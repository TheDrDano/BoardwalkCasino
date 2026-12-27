"use client";

import {
  createContext,
  startTransition,
  useActionState,
  useContext,
  useEffect,
  useState,
  type ComponentProps,
  type ReactNode,
} from "react";

import { cn } from "@/lib/utils";

type ActionState = { ok?: string; error?: string };

const Pending = createContext(false);

/**
 * A panel form that says what happened.
 *
 * It submits by hand instead of through `action`, because React empties a form after its action
 * ran, also when it was refused, and then a typo costs you the whole message you wrote.
 */
export function ActionForm({
  action,
  fields,
  children,
  className,
}: {
  action: (previous: ActionState, form: FormData) => Promise<ActionState>;
  /** Values that go along without being shown, such as whose account it is. */
  fields?: Record<string, string>;
  children: ReactNode;
  className?: string;
}) {
  const [state, run, pending] = useActionState(action, {});

  // "Saved" is about the last click, so it doesn't stay.
  const [shown, setShown] = useState<ActionState>({});
  useEffect(() => {
    setShown(state);
    if (!state.ok) return;
    const timer = setTimeout(() => setShown({}), 6_000);
    return () => clearTimeout(timer);
  }, [state]);

  return (
    <form
      onSubmit={(event) => {
        event.preventDefault();
        const submitter = (event.nativeEvent as SubmitEvent).submitter;
        const form = new FormData(event.currentTarget, submitter);
        startTransition(() => run(form));
      }}
    >
      {Object.entries(fields ?? {}).map(([name, value]) => (
        <input key={name} type="hidden" name={name} value={value} />
      ))}
      <Pending.Provider value={pending}>
        <div className={cn("flex flex-wrap items-end gap-2", className)}>{children}</div>
      </Pending.Provider>
      <p
        role="status"
        className={cn(
          "text-xs font-bold",
          (shown.ok || shown.error) && "mt-1.5",
          shown.error ? "text-berry" : "text-grass-deep",
        )}
      >
        {shown.error ?? shown.ok}
      </p>
    </form>
  );
}

const TONES = {
  plain: "border-line bg-paper text-ink hover:border-line-strong hover:bg-mist",
  good: "border-grass/50 bg-grass-wash text-grass-deep hover:border-grass",
  bad: "border-berry/50 bg-berry-wash text-berry-deep hover:border-berry",
  main: "border-sea-deep bg-sea-deep text-white hover:brightness-110",
};

/** With `confirm`, the first click only asks. Used for anything that's hard to take back. */
export function Submit({
  children,
  tone = "plain",
  confirm,
  className,
  ...props
}: ComponentProps<"button"> & { tone?: keyof typeof TONES; confirm?: string }) {
  const pending = useContext(Pending);
  const [armed, setArmed] = useState(false);

  useEffect(() => {
    if (!armed) return;
    const timer = setTimeout(() => setArmed(false), 4_000);
    return () => clearTimeout(timer);
  }, [armed]);

  return (
    <button
      type="submit"
      disabled={pending}
      onClick={(event) => {
        if (confirm && !armed) {
          event.preventDefault();
          setArmed(true);
        } else {
          setArmed(false);
        }
      }}
      className={cn(
        "h-9 whitespace-nowrap rounded-lg border-2 px-3.5 text-sm font-bold transition-colors disabled:opacity-50",
        armed ? "border-berry bg-berry text-white" : TONES[tone],
        className,
      )}
      {...props}
    >
      {armed ? confirm : children}
    </button>
  );
}

export const inputClass =
  "h-9 min-w-0 rounded-lg border-2 border-line bg-paper px-2.5 text-sm text-ink outline-none transition-colors placeholder:text-ink-faint focus:border-sea";

export function Field({
  label,
  className,
  children,
}: {
  label: string;
  className?: string;
  children: ReactNode;
}) {
  return (
    <label className={cn("block", className)}>
      <span className="mb-1 block text-xs font-bold text-ink-soft">{label}</span>
      {children}
    </label>
  );
}
