import { requireOperator } from "@/app/manage/guard";
import { LogList, PageTitle } from "@/components/admin/parts";
import { Panel } from "@/components/ui";
import { auditTrail } from "@/server/admin/queries";

export const metadata = { title: "Log" };
export const dynamic = "force-dynamic";

export default async function LogPage() {
  await requireOperator();
  const entries = await auditTrail({ limit: 200 });

  return (
    <div>
      <PageTitle title="Log">
        <p className="text-sm text-ink-soft">Everything staff changed, newest first. Nobody can edit this.</p>
      </PageTitle>
      <Panel className="overflow-hidden p-0">
        <LogList entries={entries} />
      </Panel>
    </div>
  );
}
