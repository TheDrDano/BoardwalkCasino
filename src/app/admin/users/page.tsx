import { desc, ilike, or, sql } from "drizzle-orm";
import { requireOperator } from "@/app/admin/guard";

import {
  addEmailBlock,
  adjustChips,
  banAndBlock,
  deleteUser,
  muteUser,
  removeEmailBlock,
  setBanned,
  setBrowserBan,
  setLevel,
  setRole,
  setTableBan,
} from "@/server/admin";
import { bannedEmails } from "@/db/schema";
import { Avatar, Badge, Chips, Panel } from "@/components/ui";
import { db } from "@/db";
import { users } from "@/db/schema";
import { timeAgo } from "@/lib/utils";
import { levelFor, LEVELS } from "@shared/levels.mjs";

export const metadata = { title: "Players" };
export const dynamic = "force-dynamic";

export default async function AdminUsersPage({
  searchParams,
}: {
  searchParams: Promise<{ q?: string }>;
}) {
  const actor = await requireOperator();

  const blockedAddresses = await db
    .select()
    .from(bannedEmails)
    .orderBy(desc(bannedEmails.createdAt))
    .limit(50);
  const { q } = await searchParams;

  const query = q?.trim() ?? "";

  const rows = await db
    .select()
    .from(users)
    .where(
      query
        ? or(ilike(users.username, `%${query}%`), ilike(users.displayName, `%${query}%`))
        : sql`true`,
    )
    .orderBy(desc(users.lastSeenAt))
    .limit(60);

  const canAdjust = actor.role === "admin" || actor.role === "owner";
  // Only an owner manages the team. An admin cannot promote themselves, and a
  // mod cannot promote anyone — see the guards on `setRole`.
  const canSetRoles = actor.role === "owner";

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center gap-3">
        <h1 className="text-2xl font-black text-ink">Players</h1>
        <form className="flex gap-2">
          <input
            name="q"
            defaultValue={query}
            placeholder="Search username…"
            className="rounded-lg border border-line bg-sand/70 px-3 py-1.5 text-sm outline-none focus:border-sea/60"
          />
          <button
            type="submit"
            className="rounded-lg border border-line bg-mist px-3 py-1.5 text-sm font-bold text-ink-soft hover:text-ink"
          >
            Search
          </button>
        </form>
      </div>

      {!canAdjust ? (
        <p className="rounded-lg border border-line bg-mist px-3 py-2 text-xs text-ink-faint">
          You are signed in as a moderator: you can mute, but not adjust chips or ban.
        </p>
      ) : null}

      <div className="space-y-2">
        {rows.map((user) => {
          const net = user.totalWon - user.totalWagered;
          const muted = user.mutedUntil && user.mutedUntil > new Date();

          return (
            <Panel key={user.id} className="p-3">
              <div className="flex flex-wrap items-center gap-3">
                <Avatar name={user.displayName} hue={user.avatarHue} avatarKey={user.avatarKey} size={34} />

                <div className="min-w-0 flex-1">
                  <p className="flex flex-wrap items-center gap-2 text-sm font-black text-ink">
                    {user.displayName}
                    {user.role !== "player" ? <Badge tone="sunshine">{user.role}</Badge> : null}
                    {user.banned ? <Badge tone="berry">banned</Badge> : null}
                    {user.tableBanned ? <Badge tone="berry">no tables</Badge> : null}
                    {muted ? <Badge tone="berry">muted</Badge> : null}
                    <Badge tone={user.levelOverride != null ? "coral" : "sea"}>
                      lvl {levelFor(user.totalWagered, user.levelOverride).level}
                      {user.levelOverride != null ? " (set)" : ""}
                    </Badge>
                  </p>
                  <p className="text-[11px] text-ink-faint">
                    @{user.username} · seen {timeAgo(user.lastSeenAt)} · {user.betCount} bets
                    {user.banReason ? ` · ${user.banReason}` : ""}
                  </p>
                </div>

                <div className="flex gap-4 text-right text-xs">
                  <div>
                    <p className="text-[10px] uppercase tracking-wide text-ink-faint">Balance</p>
                    <Chips credits={user.balance} compact className="text-sunshine" />
                  </div>
                  <div>
                    <p className="text-[10px] uppercase tracking-wide text-ink-faint">Wagered</p>
                    <Chips credits={user.totalWagered} compact className="text-ink-soft" />
                  </div>
                  <div>
                    <p className="text-[10px] uppercase tracking-wide text-ink-faint">Net</p>
                    <Chips
                      credits={net}
                      showSign
                      compact
                      className={net >= 0 ? "text-grass" : "text-berry"}
                    />
                  </div>
                </div>
              </div>

              <div className="mt-3 flex flex-wrap items-center gap-2 border-t border-line/40 pt-3">
                {canAdjust ? (
                  <form action={adjustChips} className="flex items-center gap-1.5">
                    <input type="hidden" name="userId" value={user.id} />
                    <input
                      name="chips"
                      type="number"
                      step="0.01"
                      placeholder="± chips"
                      required
                      className="tnum w-28 rounded-lg border border-line bg-sand/70 px-2 py-1.5 text-xs outline-none focus:border-sea/60"
                    />
                    <input
                      name="note"
                      placeholder="Reason"
                      className="w-40 rounded-lg border border-line bg-sand/70 px-2 py-1.5 text-xs outline-none focus:border-sea/60"
                    />
                    <button
                      type="submit"
                      className="rounded-lg border border-sunshine/40 bg-sunshine/10 px-3 py-1.5 text-xs font-bold text-sunshine hover:bg-sunshine/20"
                    >
                      Adjust
                    </button>
                  </form>
                ) : null}

                <form action={muteUser} className="flex items-center gap-1.5">
                  <input type="hidden" name="userId" value={user.id} />
                  <select
                    name="minutes"
                    defaultValue={muted ? "0" : "30"}
                    className="rounded-lg border border-line bg-sand/70 px-2 py-1.5 text-xs outline-none"
                  >
                    <option value="0">Unmute</option>
                    <option value="15">15 min</option>
                    <option value="30">30 min</option>
                    <option value="180">3 hours</option>
                    <option value="1440">1 day</option>
                  </select>
                  <button
                    type="submit"
                    className="rounded-lg border border-line bg-mist px-3 py-1.5 text-xs font-bold text-ink-soft hover:text-ink"
                  >
                    Apply
                  </button>
                </form>

                {/* Role management. Owners only, and never on your own row —
                    the action re-checks both, because a disabled control is a
                    suggestion and a Server Action is a POST endpoint. */}
                {canSetRoles && user.id !== actor.id ? (
                  <form action={setRole} className="flex items-center gap-1.5">
                    <input type="hidden" name="userId" value={user.id} />
                    <select
                      name="role"
                      defaultValue={user.role}
                      className="rounded-lg border border-line bg-sand/70 px-2 py-1.5 text-xs outline-none"
                    >
                      <option value="player">player</option>
                      <option value="mod">mod</option>
                      <option value="admin">admin</option>
                      <option value="owner">owner</option>
                    </select>
                    <button
                      type="submit"
                      className="rounded-lg border border-sea/40 bg-sea/10 px-3 py-1.5 text-xs font-bold text-sea hover:bg-sea/20"
                    >
                      Set role
                    </button>
                  </form>
                ) : null}

                {canAdjust ? (
                  <form action={setLevel} className="flex items-center gap-1.5">
                    <input type="hidden" name="userId" value={user.id} />
                    <select
                      name="level"
                      defaultValue={user.levelOverride ?? ""}
                      className="rounded-lg border border-line bg-sand/70 px-2 py-1.5 text-xs outline-none"
                    >
                      {/* An empty value CLEARS the override and returns the
                          account to whatever its own play has earned. */}
                      <option value="">earned ({levelFor(user.totalWagered).level})</option>
                      {LEVELS.map((entry: { level: number; name: string }) => (
                        <option key={entry.level} value={entry.level}>
                          set {entry.level} — {entry.name}
                        </option>
                      ))}
                    </select>
                    <button
                      type="submit"
                      className="rounded-lg border border-sea/40 bg-sea/10 px-3 py-1.5 text-xs font-bold text-sea hover:bg-sea/20"
                    >
                      Level
                    </button>
                  </form>
                ) : null}

                {user.id !== actor.id ? (
                  <form action={setTableBan} className="flex items-center gap-1.5">
                    <input type="hidden" name="userId" value={user.id} />
                    <input type="hidden" name="banned" value={user.tableBanned ? "false" : "true"} />
                    {!user.tableBanned ? (
                      <input
                        name="reason"
                        placeholder="Table ban reason"
                        className="w-36 rounded-lg border border-line bg-sand/70 px-2 py-1.5 text-xs outline-none"
                      />
                    ) : null}
                    <button
                      type="submit"
                      className={
                        user.tableBanned
                          ? "rounded-lg border border-grass/40 bg-grass/10 px-3 py-1.5 text-xs font-bold text-grass hover:bg-grass/20"
                          : "rounded-lg border border-line px-3 py-1.5 text-xs font-bold text-ink-faint hover:border-berry/50 hover:text-berry"
                      }
                    >
                      {user.tableBanned ? "Allow tables" : "Ban from tables"}
                    </button>
                  </form>
                ) : null}

                {user.id !== actor.id ? (
                  <form action={setBrowserBan} className="flex items-center gap-1.5">
                    <input type="hidden" name="userId" value={user.id} />
                    <input
                      type="hidden"
                      name="banned"
                      value={user.browserBanned ? "false" : "true"}
                    />
                    {!user.browserBanned ? (
                      <input
                        name="reason"
                        placeholder="Browser ban reason"
                        className="w-36 rounded-lg border border-line bg-sand/70 px-2 py-1.5 text-xs outline-none"
                      />
                    ) : null}
                    <button
                      type="submit"
                      className={
                        user.browserBanned
                          ? "rounded-lg border border-grass/40 bg-grass/10 px-3 py-1.5 text-xs font-bold text-grass hover:bg-grass/20"
                          : "rounded-lg border border-line px-3 py-1.5 text-xs font-bold text-ink-faint hover:border-berry/50 hover:text-berry"
                      }
                    >
                      {user.browserBanned ? "Allow browsers" : "Ban from browsers"}
                    </button>
                  </form>
                ) : null}

                {canAdjust && user.id !== actor.id ? (
                  <form action={setBanned} className="flex items-center gap-1.5">
                    <input type="hidden" name="userId" value={user.id} />
                    <input type="hidden" name="banned" value={user.banned ? "false" : "true"} />
                    {!user.banned ? (
                      <input
                        name="reason"
                        placeholder="Ban reason"
                        className="w-40 rounded-lg border border-line bg-sand/70 px-2 py-1.5 text-xs outline-none focus:border-berry/60"
                      />
                    ) : null}
                    <button
                      type="submit"
                      className={
                        user.banned
                          ? "rounded-lg border border-grass/40 bg-grass/10 px-3 py-1.5 text-xs font-bold text-grass hover:bg-grass/20"
                          : "rounded-lg border border-berry/40 bg-berry/10 px-3 py-1.5 text-xs font-bold text-berry hover:bg-berry/20"
                      }
                    >
                      {user.banned ? "Unban" : "Ban"}
                    </button>
                  </form>
                ) : null}

                {/* THE TWO HALVES OF A BAN, TOGETHER.

                    A plain ban stops one account; the person signs up again a
                    minute later. Blocking the address is what makes it stick,
                    and doing it as a separate click is how it gets forgotten.
                    See banAndBlock. */}
                {canAdjust && user.role === "player" && user.id !== actor.id && !user.banned ? (
                  <form action={banAndBlock} className="flex items-center gap-1.5">
                    <input type="hidden" name="userId" value={user.id} />
                    <input
                      name="reason"
                      placeholder="Ban + block email"
                      className="w-40 rounded-lg border border-line bg-sand/70 px-2 py-1.5 text-xs outline-none focus:border-berry/60"
                    />
                    <button
                      type="submit"
                      className="rounded-lg border border-berry bg-berry/15 px-3 py-1.5 text-xs font-bold text-berry hover:bg-berry/25"
                    >
                      Ban + block email
                    </button>
                  </form>
                ) : null}

                {/* Owner-only, players only, and it will not act unless the
                    username is typed in — the server re-checks all three. Ban
                    is the reversible tool and sits directly to the left; this
                    one is here for accounts that should not exist at all. */}
                {canSetRoles && user.role === "player" && user.id !== actor.id ? (
                  <form action={deleteUser} className="flex items-center gap-1.5">
                    <input type="hidden" name="userId" value={user.id} />
                    <input
                      name="confirm"
                      autoComplete="off"
                      placeholder={`type ${user.displayName}`}
                      className="w-36 rounded-lg border border-line bg-sand/70 px-2 py-1.5 text-xs outline-none focus:border-berry/60"
                    />
                    <button
                      type="submit"
                      className="rounded-lg border border-berry/40 px-3 py-1.5 text-xs font-bold text-berry hover:bg-berry/10"
                    >
                      Delete
                    </button>
                  </form>
                ) : null}
              </div>
            </Panel>
          );
        })}
      </div>

      {/* ------------------------------------------------- blocked addresses */}
      <Panel className="mb-4 space-y-3">
        <div>
          <h2 className="text-sm font-black uppercase tracking-wider text-ink-faint">
            Blocked email addresses
          </h2>
          <p className="mt-1 text-[11px] leading-relaxed text-ink-faint">
            An address here cannot start a signup at all. Matching ignores{" "}
            <strong className="text-ink-soft">+tags</strong>, so blocking{" "}
            <code className="rounded bg-mist px-1">someone@example.com</code> also blocks{" "}
            <code className="rounded bg-mist px-1">someone+2@example.com</code>. It does not ignore
            dots — Gmail treats those as the same inbox but nearly everyone else does not, and
            merging them would block strangers.
          </p>
        </div>

        <form action={addEmailBlock} className="flex flex-wrap items-center gap-2">
          <input
            name="email"
            placeholder="someone@example.com or @baddomain.com"
            required
            className="min-w-0 flex-1 rounded-lg border border-line bg-sand/70 px-2 py-1.5 text-xs outline-none focus:border-berry/60"
          />
          <input
            name="reason"
            placeholder="reason (optional)"
            className="w-40 rounded-lg border border-line bg-sand/70 px-2 py-1.5 text-xs outline-none"
          />
          <button
            type="submit"
            className="rounded-lg border border-berry/40 bg-berry/10 px-3 py-1.5 text-xs font-bold text-berry hover:bg-berry/20"
          >
            Block
          </button>
        </form>

        <p className="text-[11px] text-ink-faint">
          Starting with <code className="rounded bg-mist px-1">@</code> blocks a whole domain. That
          is for disposable-mail providers and it is a big hammer — it catches everyone on that
          domain, including people who have done nothing.
        </p>

        {blockedAddresses.length > 0 ? (
          <div className="overflow-hidden rounded-xl border-2 border-line">
            {blockedAddresses.map((row) => (
              <div
                key={row.value}
                className="flex items-center gap-3 border-b border-line/60 px-3 py-1.5 last:border-0"
              >
                <span className="min-w-0 flex-1 truncate font-mono text-xs text-ink">
                  {row.value}
                </span>
                <span className="w-40 shrink-0 truncate text-[10px] text-ink-faint">
                  {row.reason ?? ""}
                </span>
                <form action={removeEmailBlock} className="shrink-0">
                  <input type="hidden" name="value" value={row.value} />
                  <button
                    type="submit"
                    className="rounded-lg border border-line px-2 py-1 text-[10px] font-bold text-ink-faint hover:border-grass/50 hover:text-grass"
                  >
                    Unblock
                  </button>
                </form>
              </div>
            ))}
          </div>
        ) : (
          <p className="text-xs text-ink-faint">No addresses blocked.</p>
        )}
      </Panel>

      <p className="mb-2 text-[11px] leading-relaxed text-ink-faint">
        <strong className="text-ink-soft">Setting a level does not add turnover.</strong> The
        override sits alongside the earned level so leaderboards and sweepstakes weighting stay
        truthful; clearing it returns the account to what its own play has earned.{" "}
        <strong className="text-ink-soft">Deleting is permanent and not a moderation tool</strong> —
        it removes the balance, the bet history and the chat messages, and frees the name. Ban
        first; delete only what should never have existed.{" "}
        <strong className="text-ink-soft">Banning from tables is not a site ban</strong> — it bars
        the live tables and leaves the solo games alone.
      </p>

      <p className="text-[11px] leading-relaxed text-ink-faint">
        {canSetRoles ? (
          <>
            You are an owner, so you can grant roles here. You cannot change your own role, and the
            last owner cannot be demoted — recovering from either would mean a shell anyway. The
            shell path still exists as the bootstrap and the lockout escape:{" "}
            <code>npm run admin:grant -- &lt;username&gt; owner</code>.
          </>
        ) : (
          <>
            Only an owner can grant roles. The bootstrap path is a shell command
            (<code>npm run admin:grant</code>), so losing a cookie can never lock the panel.
          </>
        )}
      </p>
    </div>
  );
}
