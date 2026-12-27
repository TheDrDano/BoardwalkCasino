"use client";

import { useState } from "react";

import { Icon } from "@/components/icons";
import { useRealtime } from "@/components/realtime-provider";
import { Badge, Button, Chips, Panel } from "@/components/ui";
import { api, messageOf } from "@/lib/api";
import { minutesAffordable, TOKENS_PER_MINUTE } from "@shared/browser-policy.mjs";

/** `url` is returned once, when the browser opens. Only its hash is kept. */
type BrowserState = { error?: string; url?: string; expiresAt?: string; balance?: number };

/**
 * Where a player gets their browser link.
 *
 * The key is shown ONCE, at the moment it is issued. The server stores only a
 * hash of it, so there is no "show it again" — losing it means opening a new
 * session, which is cheap and also revokes the old link.
 */
export function BrowserPanel({
  origin,
  existing,
  onChange,
}: {
  origin: string;
  existing: { slot: string; expiresAt: string; tokensSpent: number } | null;
  onChange: () => void;
}) {
  // The meter spends outside the betting path, so nothing else would tell the
  // header that the balance is moving while a browser is open.
  const { balance, setBalance } = useRealtime();
  const [state, setState] = useState<BrowserState>({});
  const [busy, setBusy] = useState(false);
  const [copied, setCopied] = useState(false);

  const send = async (method: "POST" | "DELETE") => {
    setBusy(true);
    try {
      const next = await api<BrowserState>("/api/my-browser", { method });
      if (typeof next.balance === "number") setBalance(next.balance);
      setState(next);
      onChange();
    } catch (error) {
      setState({ error: messageOf(error) });
    }
    setBusy(false);
  };
  const open = () => send("POST");
  const close = () => send("DELETE");

  const full = state.url ? `${origin}${state.url}` : null;

  const minutes = minutesAffordable(balance);

  return (
    <div className="space-y-4">
      {/* THE PRICE FIRST. It is rented by the minute in the same tokens people
          gamble with, and finding that out from a shrinking balance would be a
          nasty surprise. */}
      <Panel className="flex flex-wrap items-baseline justify-between gap-2 border-sunshine/50">
        <p className="text-sm font-black text-ink">
          <Chips credits={TOKENS_PER_MINUTE} /> a minute
        </p>
        <p className="text-xs text-ink-faint">
          Your balance covers about{" "}
          <span className="tnum font-bold text-ink">
            {minutes >= 60
              ? `${Math.floor(minutes / 60)}h ${minutes % 60}m`
              : `${minutes} min`}
          </span>
        </p>
      </Panel>

      {full ? (
        <Panel className="space-y-3 border-grass/50">
          <h2 className="flex items-center gap-2 text-sm font-black uppercase tracking-wider text-grass">
            <Icon name="shield" size={14} /> Your browser is open
          </h2>

          {/* SHOWN ONCE. The server keeps only a hash. */}
          <p className="break-all rounded-xl border-2 border-line bg-sand/60 px-3 py-2 font-mono text-xs text-ink">
            {full}
          </p>

          <div className="flex flex-wrap gap-2">
            <Button
              type="button"
              onClick={() => {
                void navigator.clipboard?.writeText(full);
                setCopied(true);
                setTimeout(() => setCopied(false), 2_000);
              }}
            >
              {copied ? "Copied" : "Copy link"}
            </Button>
            <a href={full} target="_blank" rel="noreferrer">
              <Button variant="ghost">Open it</Button>
            </a>
          </div>

          <p className="text-[11px] leading-relaxed text-ink-faint">
            <strong className="text-ink-soft">Save this now.</strong> The key is stored only as a
            hash, so it cannot be shown again — losing it just means opening a new session, which
            also revokes this link. Anyone who has the link can drive the browser, so treat it like
            a password.
          </p>
        </Panel>
      ) : null}

      {state.error ? (
        <Panel className="text-xs font-bold text-berry">{state.error}</Panel>
      ) : null}

      <Panel className="space-y-3">
        {existing && !full ? (
          <>
            <p className="flex flex-wrap items-center gap-2 text-sm text-ink">
              <Badge tone="grass">open</Badge>
              Browser <span className="tnum font-black">{existing.slot}</span>
              <span className="text-xs text-ink-faint">
                until {new Date(existing.expiresAt).toLocaleTimeString()}
              </span>
            </p>
            <p className="text-xs text-ink-faint">
              Spent so far: <Chips credits={existing.tokensSpent} />. The meter runs while the
              session is open, whether or not you are looking at it — close it when you are done.
            </p>
            <p className="text-[11px] text-ink-faint">
              The link was shown once when it was issued. Open a new one if you no longer have it.
            </p>
          </>
        ) : null}

        <div className="flex flex-wrap gap-2">
          <Button type="button" onClick={open} disabled={busy}>
            {busy ? "Working…" : existing ? "New link" : "Open a browser"}
          </Button>
          {existing ? (
            <Button type="button" variant="ghost" onClick={close} disabled={busy}>
              Close it
            </Button>
          ) : null}
        </div>
      </Panel>

      {/* SAID PLAINLY, ON THE PAGE. The watchdog was asked for; telling people
          about it is what makes it a house rule rather than surveillance, and
          it is also the only thing that makes it work as a deterrent. */}
      <div className="space-y-2 rounded-xl border-2 border-line bg-sand/40 px-4 py-3">
        <p className="flex items-center gap-2 text-xs font-black uppercase tracking-wider text-ink-faint">
          <Icon name="shield" size={13} /> What is recorded
        </p>
        <ul className="space-y-1 text-[11px] leading-relaxed text-ink-soft">
          <li>
            <strong className="text-ink">Every search is logged</strong> against your account and
            can be read by the operators. Some searches are blocked outright.
          </li>
          <li>
            <strong className="text-ink">Every site you visit is logged</strong> by name — the
            hostname, not the page.
          </li>
          <li>
            <strong className="text-ink">Page contents are not read.</strong> Encrypted traffic is
            passed through without being opened, so what you type into a site stays between you and
            that site.
          </li>
          <li>
            The browser cannot reach anything on this machine&apos;s own network, and downloads,
            camera, microphone and printing are switched off.
          </li>
          <li>
            <strong className="text-ink">It costs tokens by the minute</strong> — the same tokens
            you gamble with. Run out and the session simply ends; nothing is owed.
          </li>
        </ul>
      </div>
    </div>
  );
}
