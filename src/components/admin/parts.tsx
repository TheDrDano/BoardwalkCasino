import Link from "next/link";
import type { ReactNode } from "react";

import { Avatar, Chips, Multiplier, Panel } from "@/components/ui";
import { GAMES_BY_KEY } from "@/lib/games";
import { cn, timeAgo } from "@/lib/utils";
import { describe } from "@/server/admin/describe";
import type { AuditEntry, findBets } from "@/server/admin/queries";

/** Pieces that more than one page of the panel uses. */

export function PageTitle({ title, children }: { title: string; children?: ReactNode }) {
  return (
    <div className="mb-5 flex flex-wrap items-end justify-between gap-3">
      <h1 className="text-2xl font-black text-ink">{title}</h1>
      {children}
    </div>
  );
}

export function Section({
  title,
  note,
  aside,
  children,
  flush,
}: {
  title: string;
  note?: ReactNode;
  aside?: ReactNode;
  children: ReactNode;
  /** For tables and lists, which bring their own spacing. */
  flush?: boolean;
}) {
  return (
    <Panel className="overflow-hidden p-0">
      <div className="flex items-center justify-between gap-3 border-b-2 border-line px-4 py-3">
        <div>
          <h2 className="text-sm font-black text-ink">{title}</h2>
          {note ? <p className="mt-0.5 text-xs text-ink-soft">{note}</p> : null}
        </div>
        {aside}
      </div>
      <div className={flush ? undefined : "p-4"}>{children}</div>
    </Panel>
  );
}

export function Empty({ children }: { children: ReactNode }) {
  return <p className="px-4 py-8 text-center text-sm text-ink-faint">{children}</p>;
}

/** Links that switch between views of the same page. */
export function Tabs({
  tabs,
  current,
  href,
}: {
  tabs: Record<string, string>;
  current: string;
  href: (key: string) => string;
}) {
  return (
    <div className="flex flex-wrap gap-1.5">
      {Object.entries(tabs).map(([key, label]) => (
        <Link
          key={key}
          href={href(key)}
          aria-current={key === current ? "true" : undefined}
          className={cn(
            "rounded-lg border-2 px-3 py-1.5 text-sm font-bold transition-colors",
            key === current
              ? "border-sea-deep bg-sea-wash text-sea-deep"
              : "border-line bg-paper text-ink-soft hover:border-line-strong hover:text-ink",
          )}
        >
          {label}
        </Link>
      ))}
    </div>
  );
}

export const th = "whitespace-nowrap px-3 py-2 text-xs font-bold text-ink-soft first:pl-4 last:pr-4";
export const td = "px-3 py-2 first:pl-4 last:pr-4";

export function Profit({ credits }: { credits: number }) {
  return (
    <Chips
      credits={credits}
      showSign
      className={credits > 0 ? "text-grass-deep" : credits < 0 ? "text-berry-deep" : "text-ink-soft"}
    />
  );
}

export function BetTable({
  bets,
  showPlayer = true,
}: {
  bets: Awaited<ReturnType<typeof findBets>>;
  showPlayer?: boolean;
}) {
  if (bets.length === 0) return <Empty>No bets.</Empty>;
  return (
    <div className="overflow-x-auto">
      <table className="w-full text-sm">
        <thead>
          <tr className="border-b border-line text-right">
            {showPlayer ? <th className={cn(th, "text-left")}>Player</th> : null}
            <th className={cn(th, "text-left")}>Game</th>
            <th className={th}>Bet</th>
            <th className={th}>Paid</th>
            <th className={th}>Player won</th>
            <th className={th}>When</th>
          </tr>
        </thead>
        <tbody>
          {bets.map((bet) => (
            <tr key={bet.id} className="border-b border-line/60 text-right last:border-0">
              {showPlayer ? (
                <td className={cn(td, "text-left")}>
                  <PlayerLink {...bet} id={bet.userId} />
                </td>
              ) : null}
              <td className={cn(td, "whitespace-nowrap text-left text-ink-soft")}>
                {GAMES_BY_KEY[bet.game]?.name ?? bet.game}
              </td>
              <td className={td}>
                <Chips credits={bet.stake} className="text-ink-soft" />
              </td>
              <td className={td}>
                <Multiplier value={bet.multiplier} />
              </td>
              <td className={td}>
                <Profit credits={bet.profit} />
              </td>
              <td className={cn(td, "whitespace-nowrap text-ink-faint")}>{timeAgo(bet.createdAt)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

export function PlayerLink({
  id,
  username,
  avatarHue,
  avatarKey,
}: {
  id: string;
  username: string;
  avatarHue: number;
  avatarKey: string | null;
}) {
  return (
    <Link href={`/manage/users/${id}`} className="inline-flex items-center gap-2 font-bold text-ink hover:underline">
      <Avatar name={username} hue={avatarHue} avatarKey={avatarKey} size={22} />
      {username}
    </Link>
  );
}

export function LogList({ entries }: { entries: AuditEntry[] }) {
  if (entries.length === 0) return <Empty>Nothing yet.</Empty>;
  return (
    <ul>
      {entries.map((entry) => (
        <li
          key={entry.id}
          className="flex items-baseline justify-between gap-4 border-b border-line/60 px-4 py-2.5 text-sm last:border-0"
        >
          <p className="min-w-0 break-words text-ink-soft">
            <strong className="text-ink">{entry.actor ?? "Someone who has left"}</strong> {describe(entry)}
          </p>
          <time
            dateTime={entry.createdAt.toISOString()}
            title={entry.createdAt.toUTCString()}
            className="shrink-0 text-xs text-ink-faint"
          >
            {timeAgo(entry.createdAt)}
          </time>
        </li>
      ))}
    </ul>
  );
}
