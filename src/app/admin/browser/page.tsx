import { and, desc, eq, gt, isNotNull, isNull, sql } from "drizzle-orm";

import { requireOperator } from "@/app/admin/guard";
import { Badge, Panel } from "@/components/ui";
import { db } from "@/db";
import {
  browserBlocklist,
  browserRequests,
  browserSearches,
  browserSessions,
  users,
} from "@/db/schema";
import { timeAgo } from "@/lib/utils";
import {
  addBrowserBlock,
  removeBrowserBlock,
  revokeBrowserSession,
  setBrowsersPaused,
} from "@/server/admin";
import { BROWSERS_PAUSED, flagState } from "@/server/settings";
import { REFUSED_SEARCHES } from "@shared/browser-policy.mjs";

export const dynamic = "force-dynamic";

/**
 * The browser watchdog.
 *
 * Searches first, because that is what this was asked for: somebody has to be
 * able to see what is being looked for, and to stop the things that should not
 * be. Refusals are one click away and are the rows worth reading.
 */
export default async function AdminBrowserPage({
  searchParams,
}: {
  searchParams: Promise<{ tab?: string; only?: string }>;
}) {
  await requireOperator();

  const { tab = "searches", only } = await searchParams;
  const refusedOnly = only === "refused";

  const searches = await db
    .select({
      id: browserSearches.id,
      term: browserSearches.term,
      refused: browserSearches.refused,
      slot: browserSearches.slot,
      createdAt: browserSearches.createdAt,
      username: users.displayName,
    })
    .from(browserSearches)
    .leftJoin(users, eq(users.id, browserSearches.userId))
    .where(refusedOnly ? isNotNull(browserSearches.refused) : undefined)
    .orderBy(desc(browserSearches.createdAt))
    .limit(200);

  const requests = await db
    .select()
    .from(browserRequests)
    .where(refusedOnly ? isNotNull(browserRequests.refused) : undefined)
    .orderBy(desc(browserRequests.createdAt))
    .limit(200);

  const sessions = await db
    .select({
      id: browserSessions.id,
      slot: browserSessions.slot,
      member: browserSessions.poolMember,
      expiresAt: browserSessions.expiresAt,
      lastSeenAt: browserSessions.lastSeenAt,
      username: users.displayName,
    })
    .from(browserSessions)
    .innerJoin(users, eq(users.id, browserSessions.userId))
    .where(and(isNull(browserSessions.revokedAt), gt(browserSessions.expiresAt, sql`now()`)))
    .orderBy(desc(browserSessions.createdAt));

  const blocks = await db
    .select()
    .from(browserBlocklist)
    .orderBy(desc(browserBlocklist.createdAt));

  const paused = await flagState(BROWSERS_PAUSED);

  const [totals] = await db
    .select({
      searches: sql<number>`count(*)::int`,
      refused: sql<number>`count(*) filter (where refused is not null)::int`,
    })
    .from(browserSearches);

  const tabs = [
    ["searches", `Searches (${totals?.searches ?? 0})`],
    ["sites", "Sites"],
    ["sessions", `Sessions (${sessions.length})`],
    ["blocklist", `Blocklist (${blocks.length})`],
  ] as const;

  return (
    <div className="space-y-4">
      <div>
        <h1 className="text-xl font-black text-ink">Browser watchdog</h1>
        <p className="mt-1 max-w-2xl text-xs leading-relaxed text-ink-faint">
          Every search typed into any browser, and every site any of them reached.{" "}
          <strong className="text-ink-soft">{totals?.refused ?? 0} searches refused.</strong>
        </p>
        <p className="mt-1 max-w-2xl text-[11px] leading-relaxed text-ink-faint">
          Searches are visible because each browser&apos;s search box points at our own watchdog,
          not because anything is decrypted. A search typed into a search engine&apos;s own page is
          inside an encrypted tunnel this system does not open — SafeSearch is forced on at the
          browser to cover that case. Page contents are never read.
        </p>
      </div>

      {/* ------------------------------------------------------ kill switch */}
      {/*
        First on the page, because it is what somebody opening this page in a
        hurry is looking for. It stops sessions that are already open, not just
        new ones — see setBrowsersPaused.
      */}
      <Panel
        className={
          paused.on
            ? "flex flex-wrap items-center gap-3 border-berry bg-berry/5"
            : "flex flex-wrap items-center gap-3"
        }
      >
        <div className="min-w-0 flex-1">
          <p className="text-sm font-black text-ink">
            {paused.on ? "Browsers are switched off" : "Browsers are running"}
          </p>
          <p className="text-[11px] leading-relaxed text-ink-faint">
            {paused.on
              ? "Nobody can open one, and any session that was open has been ended and closed."
              : "Switching off ends every live session immediately and closes the browsers behind them. Nobody keeps paying for one they cannot reach."}
            {paused.updatedAt ? ` Last changed ${timeAgo(paused.updatedAt)}.` : ""}
          </p>
        </div>

        <form action={setBrowsersPaused}>
          <input type="hidden" name="paused" value={paused.on ? "false" : "true"} />
          <button
            type="submit"
            className={
              paused.on
                ? "rounded-lg border-2 border-grass bg-grass/10 px-4 py-2 text-xs font-black text-grass hover:bg-grass/20"
                : "rounded-lg border-2 border-berry bg-berry/10 px-4 py-2 text-xs font-black text-berry hover:bg-berry/20"
            }
          >
            {paused.on ? "Switch browsers back on" : "Switch browsers off"}
          </button>
        </form>
      </Panel>

      <div className="flex flex-wrap gap-2">
        {tabs.map(([key, label]) => (
          <a
            key={key}
            href={`/admin/browser?tab=${key}`}
            className={`rounded-lg border-2 px-3 py-1.5 text-xs font-bold ${
              tab === key ? "border-sea bg-sea/10 text-sea" : "border-line text-ink-faint"
            }`}
          >
            {label}
          </a>
        ))}
        {tab === "searches" || tab === "sites" ? (
          <a
            href={`/admin/browser?tab=${tab}${refusedOnly ? "" : "&only=refused"}`}
            className={`ml-auto rounded-lg border-2 px-3 py-1.5 text-xs font-bold ${
              refusedOnly ? "border-berry bg-berry/10 text-berry" : "border-line text-ink-faint"
            }`}
          >
            {refusedOnly ? "Showing refused" : "Refused only"}
          </a>
        ) : null}
      </div>

      {/* ---------------------------------------------------------- searches */}
      {tab === "searches" ? (
        <Panel className="p-0">
          {searches.length === 0 ? (
            <p className="px-4 py-8 text-center text-sm text-ink-faint">Nothing searched yet.</p>
          ) : (
            searches.map((row) => (
              <div
                key={row.id}
                className="flex items-center gap-3 border-b border-line/60 px-4 py-2 last:border-0"
              >
                <Badge tone={row.refused ? "berry" : "neutral"}>
                  {row.refused ? "blocked" : "ok"}
                </Badge>
                <span className="w-24 shrink-0 truncate text-xs font-bold text-ink">
                  {row.username ?? "unknown"}
                </span>
                <span className="tnum w-14 shrink-0 text-[10px] text-ink-faint">
                  {row.slot ?? "—"}
                </span>
                {/* The term, exactly as typed. This column is the whole page. */}
                <span className="min-w-0 flex-1 truncate text-xs text-ink-soft">{row.term}</span>
                {row.refused ? (
                  <span className="w-36 shrink-0 truncate text-[10px] font-bold text-berry">
                    {row.refused}
                  </span>
                ) : null}
                <span className="w-16 shrink-0 text-right text-[10px] text-ink-faint">
                  {timeAgo(row.createdAt)}
                </span>
              </div>
            ))
          )}
        </Panel>
      ) : null}

      {/* ------------------------------------------------------------- sites */}
      {tab === "sites" ? (
        <Panel className="p-0">
          {requests.length === 0 ? (
            <p className="px-4 py-8 text-center text-sm text-ink-faint">Nothing visited yet.</p>
          ) : (
            requests.map((row) => (
              <div
                key={row.id}
                className="flex items-center gap-3 border-b border-line/60 px-4 py-2 last:border-0"
              >
                <Badge tone={row.refused ? "berry" : "neutral"}>{row.kind}</Badge>
                <span className="tnum w-14 shrink-0 text-[10px] text-ink-faint">
                  {row.slot ?? "—"}
                </span>
                <span className="min-w-0 flex-1 truncate text-xs font-bold text-ink">
                  {row.host}
                </span>
                {row.refused ? (
                  <span className="w-40 shrink-0 truncate text-[10px] font-bold text-berry">
                    {row.refused}
                  </span>
                ) : null}
                <span className="w-16 shrink-0 text-right text-[10px] text-ink-faint">
                  {timeAgo(row.createdAt)}
                </span>
              </div>
            ))
          )}
        </Panel>
      ) : null}

      {/* ---------------------------------------------------------- sessions */}
      {tab === "sessions" ? (
        <Panel className="p-0">
          {sessions.length === 0 ? (
            <p className="px-4 py-8 text-center text-sm text-ink-faint">Nobody has one open.</p>
          ) : (
            sessions.map((row) => (
              <div
                key={row.id}
                className="flex items-center gap-3 border-b border-line/60 px-4 py-2 last:border-0"
              >
                <span className="tnum w-16 shrink-0 text-xs font-black text-ink">{row.slot}</span>
                <span className="w-28 shrink-0 truncate text-xs font-bold text-ink-soft">
                  {row.username}
                </span>
                <span className="min-w-0 flex-1 truncate text-[10px] text-ink-faint">
                  {row.member}
                </span>
                <span className="w-24 shrink-0 text-right text-[10px] text-ink-faint">
                  {row.lastSeenAt ? `seen ${timeAgo(row.lastSeenAt)}` : "never opened"}
                </span>
                <form action={revokeBrowserSession} className="shrink-0">
                  <input type="hidden" name="id" value={row.id} />
                  <button
                    type="submit"
                    className="rounded-lg border border-berry/40 px-2 py-1 text-[10px] font-bold text-berry hover:bg-berry/10"
                  >
                    Revoke
                  </button>
                </form>
              </div>
            ))
          )}
        </Panel>
      ) : null}

      {/* --------------------------------------------------------- blocklist */}
      {tab === "blocklist" ? (
        <div className="space-y-3">
          <Panel className="space-y-2">
            <h2 className="text-xs font-black uppercase tracking-wider text-ink-faint">
              Add a block
            </h2>
            <form action={addBrowserBlock} className="flex flex-wrap items-center gap-2">
              <select
                name="kind"
                className="rounded-lg border border-line bg-sand/70 px-2 py-1.5 text-xs outline-none"
              >
                <option value="search">search term</option>
                <option value="host">site</option>
              </select>
              <input
                name="pattern"
                placeholder="regular expression"
                required
                className="min-w-0 flex-1 rounded-lg border border-line bg-sand/70 px-2 py-1.5 font-mono text-xs outline-none focus:border-sea"
              />
              <input
                name="reason"
                placeholder="reason (optional)"
                className="w-40 rounded-lg border border-line bg-sand/70 px-2 py-1.5 text-xs outline-none"
              />
              <button
                type="submit"
                className="rounded-lg border border-sea/40 bg-sea/10 px-3 py-1.5 text-xs font-bold text-sea hover:bg-sea/20"
              >
                Block
              </button>
            </form>
            <p className="text-[11px] leading-relaxed text-ink-faint">
              Matched case-insensitively as a regular expression. An invalid one is rejected here
              rather than at match time, so a typo cannot become a block that silently never fires.
              Keep them narrow — a broad pattern blocks a medical question or somebody&apos;s
              surname, and the person it was aimed at just rephrases.
            </p>
          </Panel>

          <Panel className="p-0">
            {blocks.length === 0 ? (
              <p className="px-4 py-6 text-center text-sm text-ink-faint">
                No operator blocks. {REFUSED_SEARCHES.length} built-in refusals still apply.
              </p>
            ) : (
              blocks.map((row) => (
                <div
                  key={row.id}
                  className="flex items-center gap-3 border-b border-line/60 px-4 py-2 last:border-0"
                >
                  <Badge tone="neutral">{row.kind}</Badge>
                  <span className="min-w-0 flex-1 truncate font-mono text-xs text-ink">
                    {row.pattern}
                  </span>
                  <span className="w-32 shrink-0 truncate text-[10px] text-ink-faint">
                    {row.reason ?? ""}
                  </span>
                  <form action={removeBrowserBlock} className="shrink-0">
                    <input type="hidden" name="id" value={row.id} />
                    <button
                      type="submit"
                      className="rounded-lg border border-line px-2 py-1 text-[10px] font-bold text-ink-faint hover:border-berry/50 hover:text-berry"
                    >
                      Remove
                    </button>
                  </form>
                </div>
              ))
            )}
          </Panel>

          <p className="text-[11px] leading-relaxed text-ink-faint">
            <strong className="text-ink-soft">{REFUSED_SEARCHES.length} refusals are built in</strong>{" "}
            and cannot be removed from here — they cover the categories where the operator would be
            hosting the search. Everything else relies on the two things that actually work:
            SafeSearch forced on at the browser, and every search being recorded where you can read
            it. Being seen is a better deterrent than a word list.
          </p>
        </div>
      ) : null}
    </div>
  );
}
