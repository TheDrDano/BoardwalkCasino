import { desc, eq } from "drizzle-orm";
import { requireOperator } from "@/app/admin/guard";

import { Avatar, Panel } from "@/components/ui";
import { db } from "@/db";
import { auditLog, users } from "@/db/schema";
import { timeAgo } from "@/lib/utils";

export const metadata = { title: "Audit" };
export const dynamic = "force-dynamic";

/**
 * The operator audit trail.
 *
 * Every chip adjustment, ban, mute, game toggle and deleted message lands here
 * with an actor attached. The panel writes it and nothing else reads it — the
 * point is that "who gave this account four million chips" always has an
 * answer, without anyone having to have thought to log it at the time.
 */
export default async function AdminAuditPage() {
  await requireOperator();

  const rows = await db
    .select({
      id: auditLog.id,
      action: auditLog.action,
      targetType: auditLog.targetType,
      targetId: auditLog.targetId,
      meta: auditLog.meta,
      createdAt: auditLog.createdAt,
      actor: users.displayName,
      avatarHue: users.avatarHue,
    })
    .from(auditLog)
    .leftJoin(users, eq(users.id, auditLog.actorId))
    .orderBy(desc(auditLog.createdAt))
    .limit(200);

  return (
    <div className="space-y-5">
      <h1 className="text-2xl font-black text-ink">Audit log</h1>

      <Panel className="p-0">
        {rows.length === 0 ? (
          <p className="py-12 text-center text-sm text-ink-faint">Nothing logged yet.</p>
        ) : (
          rows.map((entry) => (
            <div
              key={entry.id}
              className="flex items-start gap-3 border-b border-line/25 px-4 py-2.5 last:border-0"
            >
              <Avatar name={entry.actor ?? "system"} hue={entry.avatarHue ?? 200} size={24} />
              <div className="min-w-0 flex-1">
                <p className="text-xs">
                  <span className="font-bold text-ink-soft">{entry.actor ?? "system"}</span>{" "}
                  <span className="font-mono text-sea">{entry.action}</span>{" "}
                  {entry.targetType ? (
                    <span className="text-ink-faint">
                      {entry.targetType} {entry.targetId?.slice(0, 8)}
                    </span>
                  ) : null}
                </p>
                {Object.keys(entry.meta as object).length > 0 ? (
                  <pre className="mt-0.5 overflow-x-auto text-[10px] text-ink-faint">
                    {JSON.stringify(entry.meta)}
                  </pre>
                ) : null}
              </div>
              <span className="shrink-0 text-[10px] text-ink-faint">{timeAgo(entry.createdAt)}</span>
            </div>
          ))
        )}
      </Panel>
    </div>
  );
}
