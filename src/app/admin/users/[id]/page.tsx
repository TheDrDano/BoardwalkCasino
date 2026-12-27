import Link from "next/link";
import { notFound } from "next/navigation";
import type { ReactNode } from "react";

import { requireOperator } from "@/app/admin/guard";
import { ActionForm, Field, inputClass, Submit } from "@/components/admin/form";
import { BetTable, Empty, LogList, Profit, Section, td, th } from "@/components/admin/parts";
import { isMuted, PlayerBadges } from "@/components/admin/player-badges";
import { Avatar, Chips, Stat } from "@/components/ui";
import type { User } from "@/db/schema";
import { cn, timeAgo } from "@/lib/utils";
import {
  adjustTokens,
  deleteUser,
  muteUser,
  setBanned,
  setBrowserBan,
  setLevel,
  setRole,
  setTableBan,
} from "@/server/admin/players";
import { playerDetail } from "@/server/admin/queries";
import { hasRole } from "@/server/auth";
import { LEVELS, levelFor } from "@shared/levels.mjs";

export const metadata = { title: "Player" };
export const dynamic = "force-dynamic";

const KINDS: Record<string, string> = {
  signup: "Starting tokens",
  bonus: "Bonus",
  adjustment: "Changed by staff",
  buyin: "Took to a table",
  cashout: "Brought back from a table",
  rake: "Rake",
  tip: "Tip",
  refund: "Refund",
  browser: "Browser",
};

const RANK: Record<string, number> = { player: 0, mod: 1, admin: 2, owner: 3 };

export default async function PlayerPage({ params }: { params: Promise<{ id: string }> }) {
  const actor = await requireOperator();
  const { id } = await params;
  const detail = /^[0-9a-f-]{36}$/.test(id) ? await playerDetail(id) : null;
  if (!detail) notFound();
  const { player } = detail;

  const admin = hasRole(actor, "admin");
  const owner = hasRole(actor, "owner");
  const below = player.id !== actor.id && RANK[player.role] < RANK[actor.role];

  return (
    <div>
      <Link href="/admin/users" className="text-sm font-bold text-sea-deep hover:underline">
        All players
      </Link>

      <div className="mb-5 mt-3 flex items-center gap-4">
        <Avatar name={player.displayName} hue={player.avatarHue} avatarKey={player.avatarKey} size={56} />
        <div className="min-w-0">
          <h1 className="flex flex-wrap items-center gap-2 text-2xl font-black text-ink">
            {player.displayName} <PlayerBadges player={player} />
          </h1>
          <p className="break-words text-sm text-ink-soft">
            {player.email ?? "No email address"}
            {player.googleSub ? ", signs in with Google" : ""}. Joined{" "}
            {player.createdAt.toLocaleDateString("en-US", { dateStyle: "medium" })}, last seen{" "}
            {timeAgo(player.lastSeenAt)}.
          </p>
        </div>
      </div>

      <div className="mb-5 grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6">
        <Stat label="Balance" value={<Chips credits={player.balance} />} />
        <Stat label="Won or lost" value={<Profit credits={player.totalWon - player.totalWagered} />} />
        <Stat label="Wagered" value={<Chips credits={player.totalWagered} compact />} />
        <Stat label="Bets" value={player.betCount.toLocaleString()} />
        <Stat label="Best hit" value={`${player.biggestMultiplier.toFixed(2)}×`} />
        <Stat label="Level" value={levelFor(player.totalWagered, player.levelOverride).level} />
      </div>

      <div className="grid items-start gap-5 lg:grid-cols-[1fr_1.3fr]">
        <div className="space-y-5">
          {admin ? (
            <Section title="Tokens">
              <ActionForm action={adjustTokens} fields={{ userId: player.id }}>
                <Field label="How many" className="w-32">
                  <input
                    name="amount"
                    type="number"
                    min={1}
                    step={1}
                    required
                    className={cn(inputClass, "tnum w-full")}
                  />
                </Field>
                <Field label="Reason" className="min-w-40 flex-1">
                  <input name="note" maxLength={200} className={cn(inputClass, "w-full")} />
                </Field>
                <Submit tone="good" name="direction" value="give">
                  Give
                </Submit>
                <Submit tone="bad" name="direction" value="take" confirm="Take them?">
                  Take
                </Submit>
              </ActionForm>
            </Section>
          ) : null}

          <Section title="What they can do" flush>
            {below ? (
              <Access player={player} admin={admin} />
            ) : (
              <Empty>
                {player.id === actor.id
                  ? "This is you. Someone else has to change this."
                  : `Only someone above ${player.role} can change this.`}
              </Empty>
            )}
          </Section>

          {admin ? (
            <Section title="Level and role">
              <div className="space-y-4">
                <ActionForm
                  key={`level-${player.levelOverride}`}
                  action={setLevel}
                  fields={{ userId: player.id }}
                >
                  <Field label="Level" className="min-w-48 flex-1">
                    <select
                      name="level"
                      defaultValue={player.levelOverride ?? ""}
                      className={cn(inputClass, "w-full")}
                    >
                      <option value="">What they earned ({levelFor(player.totalWagered).level})</option>
                      {LEVELS.map((entry: { level: number; name: string }) => (
                        <option key={entry.level} value={entry.level}>
                          {entry.level}: {entry.name}
                        </option>
                      ))}
                    </select>
                  </Field>
                  <Submit>Set level</Submit>
                </ActionForm>

                {owner && player.id !== actor.id ? (
                  <ActionForm key={`role-${player.role}`} action={setRole} fields={{ userId: player.id }}>
                    <Field label="Role" className="min-w-48 flex-1">
                      <select name="role" defaultValue={player.role} className={cn(inputClass, "w-full")}>
                        <option value="player">Player</option>
                        <option value="mod">Mod: mutes, tables, chat</option>
                        <option value="admin">Admin: also tokens, bans, games</option>
                        <option value="owner">Owner: also roles, email, deleting</option>
                      </select>
                    </Field>
                    <Submit confirm="Change role?">Set role</Submit>
                  </ActionForm>
                ) : null}
              </div>
            </Section>
          ) : null}

          {owner && below && player.role === "player" ? (
            <Section
              title="Delete this account"
              note="Their tokens, bets and messages go with it. Nothing brings them back."
            >
              <ActionForm action={deleteUser} fields={{ userId: player.id }}>
                <Field label={`Type ${player.displayName} to confirm`} className="min-w-48 flex-1">
                  <input name="confirm" autoComplete="off" required className={cn(inputClass, "w-full")} />
                </Field>
                <Submit tone="bad" confirm="Delete for good?">
                  Delete
                </Submit>
              </ActionForm>
            </Section>
          ) : null}
        </div>

        <div className="space-y-5">
          <Section title="Latest bets" flush>
            <BetTable bets={detail.bets} showPlayer={false} />
          </Section>

          <Section title="Other token changes" note="Everything except bets" flush>
            {detail.tokens.length === 0 ? (
              <Empty>None.</Empty>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-sm">
                  <thead>
                    <tr className="border-b border-line text-right">
                      <th className={cn(th, "text-left")}>What</th>
                      <th className={th}>Tokens</th>
                      <th className={th}>Balance after</th>
                      <th className={th}>When</th>
                    </tr>
                  </thead>
                  <tbody>
                    {detail.tokens.map((row) => (
                      <tr key={row.id} className="border-b border-line/60 text-right last:border-0">
                        <td className={cn(td, "text-left text-ink-soft")}>
                          {KINDS[row.kind] ?? row.kind}
                          {row.actor || row.note ? (
                            <span className="block text-xs text-ink-faint">
                              {[row.actor, row.note].filter(Boolean).join(": ")}
                            </span>
                          ) : null}
                        </td>
                        <td className={td}>
                          <Profit credits={row.amount} />
                        </td>
                        <td className={td}>
                          <Chips credits={row.balanceAfter} className="text-ink-soft" />
                        </td>
                        <td className={cn(td, "whitespace-nowrap text-ink-faint")}>{timeAgo(row.createdAt)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </Section>

          <Section title="What staff did here" flush>
            <LogList entries={detail.log} />
          </Section>
        </div>
      </div>
    </div>
  );
}

function Access({ player, admin }: { player: User; admin: boolean }) {
  const fields = { userId: player.id };
  const muted = isMuted(player);
  const reason = (
    <input
      name="reason"
      maxLength={200}
      aria-label="Reason"
      placeholder="Reason, shown to them"
      className={cn(inputClass, "min-w-0 flex-1 basis-40")}
    />
  );

  return (
    <div className="divide-y divide-line/60">
      <Row
        title="Chat"
        state={muted ? `Muted until ${player.mutedUntil!.toLocaleString("en-US", { dateStyle: "medium", timeStyle: "short" })}` : "Can chat"}
      >
        <ActionForm key={String(muted)} action={muteUser} fields={muted ? { ...fields, minutes: "0" } : fields}>
          {muted ? (
            <Submit tone="good">Let them chat</Submit>
          ) : (
            <>
              <select name="minutes" defaultValue="30" aria-label="How long" className={inputClass}>
                <option value="15">15 minutes</option>
                <option value="30">30 minutes</option>
                <option value="180">3 hours</option>
                <option value="1440">1 day</option>
                <option value="10080">1 week</option>
              </select>
              <Submit>Mute</Submit>
            </>
          )}
        </ActionForm>
      </Row>

      <Row
        title="Live tables"
        state={player.tableBanned ? `Barred: ${player.tableBanReason}` : "Can sit at poker and blackjack tables"}
      >
        <ActionForm
          key={String(player.tableBanned)}
          action={setTableBan}
          fields={{ ...fields, banned: String(!player.tableBanned) }}
        >
          {player.tableBanned ? null : reason}
          <Submit tone={player.tableBanned ? "good" : "plain"}>{player.tableBanned ? "Let them back" : "Bar"}</Submit>
        </ActionForm>
      </Row>

      {admin ? (
        <>
          <Row
            title="Browser"
            state={
              player.browserBanned
                ? `Barred${player.browserBanReason ? `: ${player.browserBanReason}` : ""}`
                : "Can rent a browser"
            }
          >
            <ActionForm
              key={String(player.browserBanned)}
              action={setBrowserBan}
              fields={{ ...fields, banned: String(!player.browserBanned) }}
            >
              {player.browserBanned ? null : reason}
              <Submit tone={player.browserBanned ? "good" : "plain"}>
                {player.browserBanned ? "Let them back" : "Bar"}
              </Submit>
            </ActionForm>
          </Row>

          <Row
            title="The whole site"
            state={player.banned ? `Banned: ${player.banReason}` : "Can sign in and play"}
          >
            <ActionForm
              key={String(player.banned)}
              action={setBanned}
              fields={{ ...fields, banned: String(!player.banned) }}
            >
              {player.banned ? null : (
                <>
                  {reason}
                  {player.email ? (
                    <label className="flex h-9 items-center gap-2 text-sm text-ink">
                      <input type="checkbox" name="blockEmail" defaultChecked className="size-4 accent-berry" />
                      Block their email too
                    </label>
                  ) : null}
                </>
              )}
              {player.banned ? (
                <Submit tone="good">Lift the ban</Submit>
              ) : (
                <Submit tone="bad" confirm="Ban them?">
                  Ban
                </Submit>
              )}
            </ActionForm>
          </Row>
        </>
      ) : null}
    </div>
  );
}

function Row({ title, state, children }: { title: string; state: string; children: ReactNode }) {
  return (
    <div className="space-y-2 px-4 py-3">
      <p className="text-sm">
        <strong className="text-ink">{title}</strong>
        <span className="block text-xs text-ink-soft">{state}</span>
      </p>
      {children}
    </div>
  );
}
