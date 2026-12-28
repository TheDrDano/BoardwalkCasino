import { and, desc, eq, gt, isNotNull, isNull, sql } from "drizzle-orm";
import Link from "next/link";

import { requireOperator } from "@/app/manage/guard";
import { ActionForm, Field, Submit } from "@/components/admin/form";
import { Empty, PageTitle, Section, Tabs, td, th } from "@/components/admin/parts";
import { inputClass } from "@/components/admin/styles";
import { Panel } from "@/components/ui";
import { db } from "@/db";
import { browserBlocklist, browserRequests, browserSearches, browserSessions, savedBrowsers, users } from "@/db/schema";
import { cn, timeAgo } from "@/lib/utils";
import {
  addBrowserBlock,
  clearPlayerBrowser,
  removeBrowserBlock,
  revokeBrowserSession,
  setBrowsersPaused,
} from "@/server/admin/house";
import { hasRole } from "@/server/auth";
import { BROWSERS_PAUSED, flagState } from "@/server/settings";
import { REFUSED_SEARCHES, SAVED_DAYS } from "@shared/browser-policy.mjs";

export const metadata = { title: "Browsers" };
export const dynamic = "force-dynamic";

const TABS = { open: "Open now", saved: "Saved", searches: "Searches", sites: "Sites", blocks: "Blocked" };

/** Who rents a browser, what was looked up in it, and what's refused. */
export default async function BrowsersPage({
  searchParams,
}: {
  searchParams: Promise<{ tab?: string; only?: string }>;
}) {
  const actor = await requireOperator();
  const admin = hasRole(actor, "admin");

  const params = await searchParams;
  const tab = (params.tab && params.tab in TABS ? params.tab : "open") as keyof typeof TABS;
  const refused = params.only === "refused";
  const paused = await flagState(BROWSERS_PAUSED);

  return (
    <div>
      <PageTitle title="Browsers" />

      <Panel className={cn("mb-5 flex flex-wrap items-center justify-between gap-4", paused.on && "border-berry/50 bg-berry-wash")}>
        <div>
          <p className="font-black text-ink">{paused.on ? "Browsers are off" : "Browsers are on"}</p>
          <p className="text-sm text-ink-soft">
            {paused.on
              ? "Nobody can open one."
              : "Turning them off also closes the ones that are open, and nobody keeps paying."}
            {paused.updatedAt ? ` Last changed ${timeAgo(paused.updatedAt)}.` : ""}
          </p>
        </div>
        {admin ? (
          <ActionForm
            action={setBrowsersPaused}
            fields={{ paused: String(!paused.on) }}
          >
            {paused.on ? (
              <Submit tone="good">Turn on</Submit>
            ) : (
              <Submit tone="bad" confirm="Turn off and close all?">
                Turn off
              </Submit>
            )}
          </ActionForm>
        ) : null}
      </Panel>

      <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
        <Tabs tabs={TABS} current={tab} href={(key) => `/manage/browser?tab=${key}`} />
        {tab === "searches" || tab === "sites" ? (
          <Link
            href={`/manage/browser?tab=${tab}${refused ? "" : "&only=refused"}`}
            className="text-sm font-bold text-sea-deep hover:underline"
          >
            {refused ? "Show everything" : "Show only what was refused"}
          </Link>
        ) : null}
      </div>

      {tab === "open" ? <Open admin={admin} /> : null}
      {tab === "saved" ? <Saved admin={admin} /> : null}
      {tab === "searches" ? <Searches refused={refused} /> : null}
      {tab === "sites" ? <Sites refused={refused} /> : null}
      {tab === "blocks" ? <Blocks admin={admin} /> : null}
    </div>
  );
}

async function Open({ admin }: { admin: boolean }) {
  const sessions = await db
    .select({
      id: browserSessions.id,
      userId: browserSessions.userId,
      member: browserSessions.poolMember,
      createdAt: browserSessions.createdAt,
      lastSeenAt: browserSessions.lastSeenAt,
      username: users.displayName,
    })
    .from(browserSessions)
    .innerJoin(users, eq(users.id, browserSessions.userId))
    .where(and(isNull(browserSessions.revokedAt), gt(browserSessions.expiresAt, sql`now()`)))
    .orderBy(desc(browserSessions.createdAt));

  return (
    <Panel className="overflow-hidden p-0">
      {sessions.length === 0 ? <Empty>Nobody has one open.</Empty> : null}
      <ul className="divide-y divide-line/60">
        {sessions.map((row) => (
          <li key={row.id} className="flex items-center justify-between gap-3 px-4 py-2.5 text-sm">
            <p className="text-ink-soft">
              <Link href={`/manage/users/${row.userId}`} className="font-bold text-ink hover:underline">
                {row.username}
              </Link>{" "}
              on {row.member}, opened {timeAgo(row.createdAt)},{" "}
              {row.lastSeenAt ? `last used ${timeAgo(row.lastSeenAt)}` : "never used"}
            </p>
            {admin ? (
              <ActionForm action={revokeBrowserSession} fields={{ id: row.id }}>
                <Submit tone="bad" confirm="Close it?">
                  Close
                </Submit>
              </ActionForm>
            ) : null}
          </li>
        ))}
      </ul>
    </Panel>
  );
}

async function Saved({ admin }: { admin: boolean }) {
  const rows = await db
    .select({
      userId: savedBrowsers.userId,
      savedAt: savedBrowsers.savedAt,
      bytes: savedBrowsers.bytes,
      username: users.displayName,
    })
    .from(savedBrowsers)
    .innerJoin(users, eq(users.id, savedBrowsers.userId))
    .where(isNotNull(savedBrowsers.savedAt))
    .orderBy(desc(savedBrowsers.bytes));
  const megabytes = (bytes: number) => `${(bytes / 1e6).toFixed(1)} MB`;

  return (
    <Section
      title={`${rows.length} saved, ${megabytes(rows.reduce((sum, row) => sum + row.bytes, 0))} in all`}
      note={`A player's logins, history and tabs, for their next visit. Deleted after ${SAVED_DAYS} days without one.`}
      flush
    >
      {rows.length === 0 ? <Empty>Nobody has one yet. It&apos;s saved when they close their browser.</Empty> : null}
      <ul className="divide-y divide-line/60">
        {rows.map((row) => (
          <li key={row.userId} className="flex items-center justify-between gap-3 px-4 py-2.5 text-sm">
            <p className="text-ink-soft">
              <Link href={`/manage/users/${row.userId}`} className="font-bold text-ink hover:underline">
                {row.username}
              </Link>
              , {megabytes(row.bytes)}, saved {timeAgo(row.savedAt!)}
            </p>
            {admin ? (
              <ActionForm action={clearPlayerBrowser} fields={{ userId: row.userId }}>
                <Submit tone="bad" confirm="Delete it for good?">
                  Delete
                </Submit>
              </ActionForm>
            ) : null}
          </li>
        ))}
      </ul>
    </Section>
  );
}

async function Searches({ refused }: { refused: boolean }) {
  const rows = await db
    .select({
      id: browserSearches.id,
      what: browserSearches.term,
      refused: browserSearches.refused,
      createdAt: browserSearches.createdAt,
      username: users.displayName,
    })
    .from(browserSearches)
    .leftJoin(users, eq(users.id, browserSearches.userId))
    .where(refused ? isNotNull(browserSearches.refused) : undefined)
    .orderBy(desc(browserSearches.createdAt))
    .limit(200);
  return <Visits rows={rows} what="Searched for" />;
}

async function Sites({ refused }: { refused: boolean }) {
  const rows = await db
    .select({
      id: browserRequests.id,
      what: browserRequests.host,
      refused: browserRequests.refused,
      createdAt: browserRequests.createdAt,
      // The proxy only knows the session's six digits, and those can come back later for
      // someone else. So it's whoever had them last at that moment.
      username: sql<string | null>`(
        select u.display_name from browser_sessions s join users u on u.id = s.user_id
         where s.slot = "browser_requests"."slot" and s.created_at <= "browser_requests"."created_at"
         order by s.created_at desc limit 1)`,
    })
    .from(browserRequests)
    .where(refused ? isNotNull(browserRequests.refused) : undefined)
    .orderBy(desc(browserRequests.createdAt))
    .limit(200);
  return <Visits rows={rows} what="Site" />;
}

function Visits({
  rows,
  what,
}: {
  rows: Array<{ id: string; what: string; refused: string | null; createdAt: Date; username: string | null }>;
  what: string;
}) {
  return (
    <Panel className="overflow-hidden p-0">
      {rows.length === 0 ? (
        <Empty>Nothing yet.</Empty>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b border-line text-left">
                <th className={th}>Player</th>
                <th className={th}>{what}</th>
                <th className={th}>Refused because</th>
                <th className={cn(th, "text-right")}>When</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((row) => (
                <tr key={row.id} className="border-b border-line/60 last:border-0">
                  <td className={cn(td, "whitespace-nowrap font-bold text-ink")}>{row.username ?? "Unknown"}</td>
                  <td className={cn(td, "break-all text-ink")}>{row.what}</td>
                  <td className={cn(td, "font-bold text-berry-deep")}>{row.refused}</td>
                  <td className={cn(td, "whitespace-nowrap text-right text-ink-faint")}>{timeAgo(row.createdAt)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </Panel>
  );
}

async function Blocks({ admin }: { admin: boolean }) {
  const blocks = await db.select().from(browserBlocklist).orderBy(desc(browserBlocklist.createdAt));

  return (
    <Section
      title="Blocked searches and sites"
      note={`${REFUSED_SEARCHES.length} more are built in and always refused.`}
      flush
    >
      {admin ? (
        <div className="border-b border-line p-4">
          <ActionForm action={addBrowserBlock}>
            <Field label="Block a">
              <select name="kind" className={inputClass}>
                <option value="search">Search</option>
                <option value="host">Site</option>
              </select>
            </Field>
            <Field label="That contains" className="min-w-48 flex-1">
              <input
                name="pattern"
                required
                maxLength={200}
                placeholder="A word, a site, or a regular expression"
                className={cn(inputClass, "w-full")}
              />
            </Field>
            <Field label="Reason" className="w-44">
              <input name="reason" maxLength={200} className={cn(inputClass, "w-full")} />
            </Field>
            <Submit tone="bad">Block</Submit>
          </ActionForm>
        </div>
      ) : null}

      {blocks.length === 0 ? <Empty>You haven&apos;t added any.</Empty> : null}
      <ul className="divide-y divide-line/60">
        {blocks.map((row) => (
          <li key={row.id} className="flex items-center justify-between gap-3 px-4 py-2.5 text-sm">
            <p className="min-w-0 break-all font-bold text-ink">
              {row.pattern}
              <span className="block text-xs font-normal text-ink-soft">
                {row.kind === "host" ? "Site" : "Search"}
                {row.reason ? `, ${row.reason}` : ""}
              </span>
            </p>
            {admin ? (
              <ActionForm action={removeBrowserBlock} fields={{ id: row.id }}>
                <Submit>Remove</Submit>
              </ActionForm>
            ) : null}
          </li>
        ))}
      </ul>
    </Section>
  );
}
