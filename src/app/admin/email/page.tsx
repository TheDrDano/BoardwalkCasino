import { desc, eq, isNotNull, sql } from "drizzle-orm";

import { requireOperator } from "@/app/admin/guard";
import { Badge, Panel } from "@/components/ui";
import { db } from "@/db";
import { auditLog, users } from "@/db/schema";
import { timeAgo } from "@/lib/utils";
import { sendPlayerEmail } from "@/server/admin";
import { mailConfigured } from "@/server/mail";

export const dynamic = "force-dynamic";

/**
 * Writing to players.
 *
 * The only control in the panel whose effect leaves the building — see
 * `sendPlayerEmail` for why it is owner-only and why sending to everyone has to
 * be typed out.
 */
export default async function AdminEmailPage() {
  const actor = await requireOperator();

  const players = await db
    .select({ id: users.id, name: users.displayName, email: users.email })
    .from(users)
    .where(isNotNull(users.email))
    .orderBy(users.displayName);

  const [reach] = await db
    .select({ count: sql<number>`count(*)::int` })
    .from(users)
    .where(sql`email is not null and banned = false`);

  const history = await db
    .select({
      id: auditLog.id,
      meta: auditLog.meta,
      createdAt: auditLog.createdAt,
      actor: users.displayName,
    })
    .from(auditLog)
    .leftJoin(users, eq(users.id, auditLog.actorId))
    .where(eq(auditLog.action, "email.send"))
    .orderBy(desc(auditLog.createdAt))
    .limit(15);

  const isOwner = actor.role === "owner";

  return (
    <div className="space-y-4">
      <div>
        <h1 className="text-xl font-black text-ink">Email</h1>
        <p className="mt-1 max-w-2xl text-xs leading-relaxed text-ink-faint">
          Sends from <strong className="text-ink-soft">BIG Studio</strong> on the estate&apos;s
          verified domain. {reach?.count ?? 0} players can be reached.
        </p>
      </div>

      {!mailConfigured() ? (
        <Panel className="border-berry/50 text-xs text-berry">
          No mail provider is configured, so nothing will be delivered. Set RESEND_API_KEY and
          MAIL_FROM.
        </Panel>
      ) : null}

      {!isOwner ? (
        <Panel className="text-xs leading-relaxed text-ink-soft">
          Only an owner can send email. A bad mail-out cannot be recalled, and enough of them puts
          the estate&apos;s sending domain on a blocklist — which would take other products&apos;
          password resets down with it, not just the casino.
        </Panel>
      ) : (
        <Panel className="space-y-3">
          <form action={sendPlayerEmail} className="space-y-3">
            <div className="grid gap-2 sm:grid-cols-2">
              <label className="block">
                <span className="mb-1 block text-[11px] font-bold uppercase tracking-wide text-ink-faint">
                  Send to
                </span>
                <select
                  name="audience"
                  defaultValue="one"
                  className="w-full rounded-lg border-2 border-line bg-sand/70 px-2 py-2 text-sm outline-none"
                >
                  <option value="one">One player</option>
                  <option value="all">Everyone ({reach?.count ?? 0})</option>
                </select>
              </label>

              <label className="block">
                <span className="mb-1 block text-[11px] font-bold uppercase tracking-wide text-ink-faint">
                  Player
                </span>
                <select
                  name="userId"
                  className="w-full rounded-lg border-2 border-line bg-sand/70 px-2 py-2 text-sm outline-none"
                >
                  {players.map((player) => (
                    <option key={player.id} value={player.id}>
                      {player.name} — {player.email}
                    </option>
                  ))}
                </select>
              </label>
            </div>

            <label className="block">
              <span className="mb-1 block text-[11px] font-bold uppercase tracking-wide text-ink-faint">
                Subject
              </span>
              <input
                name="subject"
                required
                maxLength={160}
                className="w-full rounded-lg border-2 border-line bg-sand/70 px-3 py-2 text-sm outline-none focus:border-sea"
              />
            </label>

            <label className="block">
              <span className="mb-1 block text-[11px] font-bold uppercase tracking-wide text-ink-faint">
                Message
              </span>
              <textarea
                name="body"
                required
                rows={8}
                maxLength={8000}
                className="w-full rounded-lg border-2 border-line bg-sand/70 px-3 py-2 text-sm outline-none focus:border-sea"
              />
              {/* Escaped into the template, never rendered as markup. */}
              <span className="mt-1 block text-[11px] text-ink-faint">
                Plain text. Blank lines become paragraphs, and anything that looks like HTML is
                shown as written.
              </span>
            </label>

            <div className="flex flex-wrap items-end gap-2 rounded-xl border-2 border-sunshine/50 bg-sunshine-wash p-2.5">
              <label className="block flex-1">
                <span className="mb-1 block text-[11px] font-bold uppercase tracking-wide text-ink-faint">
                  To send to everyone, type <strong className="text-ink">everyone</strong>
                </span>
                <input
                  name="confirm"
                  autoComplete="off"
                  placeholder="everyone"
                  className="w-full rounded-lg border-2 border-line bg-paper px-3 py-2 text-sm outline-none focus:border-berry"
                />
              </label>
              <button
                type="submit"
                className="rounded-lg border-2 border-coral bg-coral px-4 py-2 text-sm font-black text-white hover:bg-coral-deep"
              >
                Send
              </button>
            </div>
          </form>

          <p className="text-[11px] leading-relaxed text-ink-faint">
            Sending to one player ignores the confirmation box. Banned accounts are never included
            when sending to everyone.
          </p>
        </Panel>
      )}

      <Panel className="p-0">
        <p className="border-b-2 border-line px-4 py-2 text-[11px] font-black uppercase tracking-wider text-ink-faint">
          Recent sends
        </p>
        {history.length === 0 ? (
          <p className="px-4 py-6 text-center text-sm text-ink-faint">Nothing sent yet.</p>
        ) : (
          history.map((row) => {
            const meta = (row.meta ?? {}) as Record<string, unknown>;
            const failed = Number(meta.failed ?? 0);

            return (
              <div
                key={row.id}
                className="flex items-center gap-3 border-b border-line/60 px-4 py-2 last:border-0"
              >
                <Badge tone={failed > 0 ? "berry" : "neutral"}>
                  {String(meta.audience ?? "?")}
                </Badge>
                <span className="min-w-0 flex-1 truncate text-xs font-bold text-ink">
                  {String(meta.subject ?? "")}
                </span>
                <span className="tnum shrink-0 text-[11px] text-ink-faint">
                  {String(meta.sent ?? 0)} sent{failed > 0 ? `, ${failed} failed` : ""}
                </span>
                <span className="w-24 shrink-0 truncate text-right text-[10px] text-ink-faint">
                  {row.actor ?? "—"} · {timeAgo(row.createdAt)}
                </span>
              </div>
            );
          })
        )}
      </Panel>
    </div>
  );
}
