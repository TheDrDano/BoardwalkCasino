"use client";

import Link from "next/link";
import { useState } from "react";

import { Icon } from "@/components/icons";
import { linkButton } from "@/components/link-button";
import { useRealtime } from "@/components/realtime-provider";
import { useSession } from "@/components/session";
import { Badge, Button, Chips, Loading, Panel } from "@/components/ui";
import { api, messageOf } from "@/lib/api";
import { useApi } from "@/lib/use-api";
import { cn } from "@/lib/utils";
import { minutesAffordable, SAVED_DAYS, TOKENS_PER_MINUTE } from "@shared/browser-policy.mjs";

type Session = { slot: string; expiresAt: string; tokensSpent: number };
/** What's kept of a player's browser for their next visit. */
type Saved = { keep: boolean; savedAt: string | null; bytes: number };
/** `saved` isn't there while the home server still runs an older version. */
type MyBrowser = { origin: string; session: Session | null; saved?: Saved };
/** `url` is returned once, when the browser opens. Only its hash is kept. */
type Opened = { error?: string; url?: string; balance?: number };

export function BrowserPanel() {
  const { user, status } = useSession();
  const { data, error, reload } = useApi<MyBrowser>("/api/my-browser");
  if (status !== "ready") return <Loading />;

  return (
    <div className="grid items-start gap-5 lg:grid-cols-[1.35fr_1fr]">
      <div className="space-y-5">
        {!user ? (
          <Panel className="flex flex-wrap items-center justify-between gap-4 p-6">
            <p className="font-bold text-ink">Make an account to rent a browser.</p>
            <Link href="/register" className={linkButton.primary}>
              Make an account
            </Link>
          </Panel>
        ) : data ? (
          <>
            <Rental data={data} reload={reload} />
            {data.saved ? <SavedBrowser saved={data.saved} open={data.session !== null} reload={reload} /> : null}
          </>
        ) : (
          <Loading error={error} />
        )}
      </div>
      <HouseRules />
    </div>
  );
}

function Rental({ data, reload }: { data: MyBrowser; reload: () => Promise<void> }) {
  // The meter spends outside the betting path, so nothing else would tell the
  // header that the balance is moving while a browser is open.
  const { balance, setBalance } = useRealtime();
  const [opened, setOpened] = useState<Opened>({});
  const [busy, setBusy] = useState(false);
  const [copied, setCopied] = useState(false);

  const send = async (method: "POST" | "DELETE") => {
    setBusy(true);
    try {
      const next = await api<Opened>("/api/my-browser", { method });
      if (typeof next.balance === "number") setBalance(next.balance);
      setOpened(next);
      await reload();
    } catch (error) {
      setOpened({ error: messageOf(error) });
    }
    setBusy(false);
  };

  const { session } = data;
  const link = opened.url ? `${data.origin}${opened.url}` : null;
  const minutes = minutesAffordable(balance);

  return (
    <Panel className="overflow-hidden p-0">
      {/* The top of a browser window. */}
      <div className="flex items-center gap-3 border-b-2 border-line bg-mist px-4 py-3">
        <span className="flex gap-1.5" aria-hidden>
          <i className="h-3 w-3 rounded-full bg-coral" />
          <i className="h-3 w-3 rounded-full bg-sunshine" />
          <i className="h-3 w-3 rounded-full bg-grass" />
        </span>
        <span className="min-w-0 flex-1 truncate rounded-lg border border-line bg-paper px-3 py-1.5 font-mono text-xs text-ink-soft">
          {link ?? (session ? `Browser ${session.slot}` : "No browser open")}
        </span>
        {session ? <Badge tone="grass">Open</Badge> : null}
      </div>

      <div className="space-y-5 p-5 sm:p-6">
        {link ? (
          <>
            <div>
              <h2 className="text-2xl font-black text-ink">Your browser is ready</h2>
              <p className="mt-1 text-sm leading-relaxed text-ink-soft">
                This link is shown once. Anyone who has it can use your browser, so treat it like a
                password. If you lose it, get a new one here.
              </p>
            </div>
            <div className="flex flex-wrap gap-3">
              <a href={link} target="_blank" rel="noreferrer" className={linkButton.primary}>
                <Icon name="globe" size={18} /> Go to my browser
              </a>
              <Button
                variant="ghost"
                className="px-5"
                onClick={() => {
                  void navigator.clipboard?.writeText(link);
                  setCopied(true);
                  setTimeout(() => setCopied(false), 2_000);
                }}
              >
                {copied ? "Copied" : "Copy the link"}
              </Button>
              <Button variant="ghost" className="px-5" onClick={() => send("DELETE")} disabled={busy}>
                Close the browser
              </Button>
            </div>
          </>
        ) : session ? (
          <>
            <div>
              <h2 className="text-2xl font-black text-ink">Your browser is open</h2>
              <p className="mt-1 text-sm leading-relaxed text-ink-soft">
                It has cost <Chips credits={session.tokensSpent} className="text-ink" /> so far, and stays open until{" "}
                {new Date(session.expiresAt).toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit" })} at
                the latest. Lost the link? A new one replaces it.
              </p>
            </div>
            <div className="flex flex-wrap gap-3">
              <Button className="px-5 py-3" onClick={() => send("POST")} disabled={busy}>
                {busy ? "One moment…" : "Get a new link"}
              </Button>
              <Button variant="ghost" className="px-5" onClick={() => send("DELETE")} disabled={busy}>
                Close the browser
              </Button>
            </div>
          </>
        ) : (
          <>
            <div>
              <h2 className="text-2xl font-black text-ink">Rent a browser</h2>
              <p className="mt-1 text-sm leading-relaxed text-ink-soft">
                It opens in a new tab, on any device you sign in from.
              </p>
            </div>
            <Button className="px-7 py-3 text-base" onClick={() => send("POST")} disabled={busy}>
              {busy ? "Opening…" : "Open my browser"}
            </Button>
          </>
        )}

        {opened.error ? (
          <p role="alert" className="rounded-xl border-2 border-berry/40 bg-berry-wash px-4 py-3 text-sm font-bold text-berry-deep">
            {opened.error}
          </p>
        ) : null}

        <p className="flex flex-wrap gap-x-6 gap-y-1 border-t-2 border-line pt-4 text-sm text-ink-soft">
          <span>
            <Chips credits={TOKENS_PER_MINUTE} className="text-ink" /> a minute while it&apos;s open
          </span>
          <span>
            Your balance is enough for{" "}
            <strong className="tnum text-ink">
              {minutes >= 60 ? `${Math.floor(minutes / 60)} h ${minutes % 60} min` : `${minutes} min`}
            </strong>
          </span>
        </p>
      </div>
    </Panel>
  );
}

const size = (bytes: number) => (bytes < 1e6 ? `${Math.max(1, Math.round(bytes / 1e3))} KB` : `${(bytes / 1e6).toFixed(1)} MB`);

function SavedBrowser({ saved, open, reload }: { saved: Saved; open: boolean; reload: () => Promise<void> }) {
  const [busy, setBusy] = useState(false);
  const [sure, setSure] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const change = async (method: "PUT" | "DELETE", body?: unknown) => {
    setBusy(true);
    setError(null);
    try {
      await api("/api/my-browser/saved", { method, body });
      await reload();
    } catch (problem) {
      setError(messageOf(problem));
    }
    setSure(false);
    setBusy(false);
  };

  return (
    <Panel className="space-y-4 p-5 sm:p-6">
      <div className="flex items-start justify-between gap-4">
        <div>
          <h2 className="text-xl font-black text-ink">Keep my browser</h2>
          <p className="mt-1 max-w-lg text-sm leading-relaxed text-ink-soft">
            Your logins, history, bookmarks and open tabs are saved when you close it, and are back the
            next time.
          </p>
        </div>
        <button
          type="button"
          role="switch"
          aria-checked={saved.keep}
          aria-label="Keep my browser"
          disabled={busy}
          onClick={() => change("PUT", { keep: !saved.keep })}
          className={cn(
            "relative mt-1 h-8 w-14 shrink-0 rounded-full border-2 transition-colors disabled:opacity-50",
            saved.keep ? "border-grass-deep bg-grass" : "border-line-strong bg-mist",
          )}
        >
          <span
            className={cn(
              "absolute top-0.5 h-6 w-6 rounded-full bg-white shadow transition-[left]",
              saved.keep ? "left-[26px]" : "left-0.5",
            )}
          />
        </button>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border-2 border-line bg-mist/60 px-4 py-3">
        <p className="text-sm text-ink-soft">
          {saved.savedAt ? (
            <>
              <strong className="text-ink">Saved {new Date(saved.savedAt).toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" })}</strong>
              , {size(saved.bytes)}. It&apos;s deleted after {SAVED_DAYS} days without a visit.
            </>
          ) : saved.keep ? (
            "Nothing saved yet. That happens the first time you close your browser."
          ) : (
            "Nothing is saved. Every visit starts with an empty browser."
          )}
        </p>
        {saved.savedAt ? (
          sure ? (
            <span className="flex gap-2">
              <Button variant="danger" onClick={() => change("DELETE")} disabled={busy}>
                Yes, clear it
              </Button>
              <Button variant="ghost" onClick={() => setSure(false)}>
                Keep it
              </Button>
            </span>
          ) : (
            <Button variant="ghost" onClick={() => setSure(true)} disabled={busy}>
              Clear my browser
            </Button>
          )
        ) : null}
      </div>
      {open && saved.savedAt && sure ? (
        <p className="text-sm text-ink-soft">
          This clears what was saved before. The browser you have open now is saved again when you close it.
        </p>
      ) : null}
      {error ? (
        <p role="alert" className="text-sm font-bold text-berry-deep">
          {error}
        </p>
      ) : null}
    </Panel>
  );
}

/** Said plainly, on the page, before anyone spends a token on it. */
function HouseRules() {
  const rules = [
    ["Every search is logged", "with your name, and the staff can read it. A few kinds of searches are blocked."],
    ["Every site you visit is logged", "by its name, and not which page you were on."],
    ["Nobody reads the pages", "What you type into a site stays between you and that site."],
    ["Your saved browser is locked", "It's encrypted, and only opens in a browser you rent. But it is on the casino's server, so don't use it for your bank."],
    ["Some things are off", "Downloads, camera, microphone and printing, and everything on the casino's own network."],
    ["It stops when your tokens do", "You never owe anything."],
  ];
  return (
    <Panel className="p-5 sm:p-6">
      <h2 className="flex items-center gap-2 text-xl font-black text-ink">
        <Icon name="shield" size={22} className="text-sea-deep" /> Good to know
      </h2>
      <ul className="mt-4 space-y-4">
        {rules.map(([title, text]) => (
          <li key={title} className="border-l-4 border-sea/40 pl-3">
            <p className="text-sm font-black text-ink">{title}</p>
            <p className="text-sm leading-relaxed text-ink-soft">{text}</p>
          </li>
        ))}
      </ul>
    </Panel>
  );
}
