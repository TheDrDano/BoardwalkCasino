import { desc, sql } from "drizzle-orm";

import { requireOperator } from "@/app/manage/guard";
import { ActionForm, Field, Submit } from "@/components/admin/form";
import { Empty, PageTitle, Section } from "@/components/admin/parts";
import { inputClass } from "@/components/admin/styles";
import { db } from "@/db";
import { bannedEmails, users } from "@/db/schema";
import { cn, timeAgo } from "@/lib/utils";
import { addEmailBlock, removeEmailBlock, sendPlayerEmail } from "@/server/admin/house";
import { hasRole } from "@/server/auth";
import { mailConfigured } from "@/server/mail";

export const metadata = { title: "Email" };
export const dynamic = "force-dynamic";

export default async function EmailPage() {
  const actor = await requireOperator("admin");

  const [[reach], players, blocked] = await Promise.all([
    db
      .select({ count: sql<number>`count(*)::int` })
      .from(users)
      .where(sql`${users.email} is not null and not ${users.banned}`),
    db
      .select({ username: users.username, email: users.email })
      .from(users)
      .where(sql`${users.email} is not null`)
      .orderBy(users.username),
    db.select().from(bannedEmails).orderBy(desc(bannedEmails.createdAt)).limit(200),
  ]);

  return (
    <div>
      <PageTitle title="Email" />

      {mailConfigured() ? null : (
        <p className="mb-5 rounded-xl border-2 border-berry/50 bg-berry-wash px-4 py-3 text-sm font-bold text-ink">
          Email isn&apos;t set up, so nothing is sent. Set RESEND_API_KEY and MAIL_FROM in .env.
        </p>
      )}

      <div className="grid grid-cols-1 items-start gap-5 lg:grid-cols-2">
        <Section title="Write to players" note={`${reach.count} players have an email address.`}>
          {hasRole(actor, "owner") ? (
            <ActionForm action={sendPlayerEmail} className="flex-col items-stretch gap-3">
              <Field label="Player">
                <input
                  name="to"
                  list="players"
                  autoComplete="off"
                  placeholder="Username"
                  className={cn(inputClass, "w-full")}
                />
                <datalist id="players">
                  {players.map((player) => (
                    <option key={player.username} value={player.username}>
                      {player.email}
                    </option>
                  ))}
                </datalist>
              </Field>
              <Field label="Subject">
                <input name="subject" required maxLength={160} className={cn(inputClass, "w-full")} />
              </Field>
              <Field label="Message">
                <textarea
                  name="body"
                  required
                  rows={8}
                  maxLength={8000}
                  className={cn(inputClass, "h-auto w-full py-2")}
                />
              </Field>
              <div className="flex flex-wrap items-end justify-between gap-3">
                <Submit tone="main" name="audience" value="one">
                  Send to this player
                </Submit>
                <div className="flex flex-wrap items-end gap-2">
                  <Field label="Type everyone to send to all">
                    <input name="confirm" autoComplete="off" className={cn(inputClass, "w-44")} />
                  </Field>
                  <Submit tone="bad" name="audience" value="all" confirm="Send to all?">
                    Send to everyone
                  </Submit>
                </div>
              </div>
            </ActionForm>
          ) : (
            <p className="text-sm text-ink-soft">Only an owner can send email. It can&apos;t be taken back.</p>
          )}
        </Section>

        <Section
          title="Blocked addresses"
          note="They can't make an account. Start with @ to block a whole domain."
          flush
        >
          <div className="border-b border-line p-4">
            <ActionForm action={addEmailBlock}>
              <Field label="Address or @domain" className="min-w-52 flex-1">
                <input name="email" required maxLength={254} className={cn(inputClass, "w-full")} />
              </Field>
              <Field label="Reason" className="w-40">
                <input name="reason" maxLength={200} className={cn(inputClass, "w-full")} />
              </Field>
              <Submit tone="bad">Block</Submit>
            </ActionForm>
          </div>
          {blocked.length === 0 ? <Empty>Nothing is blocked.</Empty> : null}
          <ul className="divide-y divide-line/60">
            {blocked.map((row) => (
              <li key={row.value} className="flex items-center justify-between gap-3 px-4 py-2.5 text-sm">
                <p className="min-w-0 break-words font-bold text-ink">
                  {row.value}
                  <span className="block text-xs font-normal text-ink-soft">
                    {row.reason ? `${row.reason}, ` : ""}
                    {timeAgo(row.createdAt)}
                  </span>
                </p>
                <ActionForm action={removeEmailBlock} fields={{ value: row.value }}>
                  <Submit>Unblock</Submit>
                </ActionForm>
              </li>
            ))}
          </ul>
        </Section>
      </div>
    </div>
  );
}
