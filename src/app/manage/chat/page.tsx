import { requireOperator } from "@/app/manage/guard";
import { ActionForm, Submit } from "@/components/admin/form";
import { Empty, PageTitle, PlayerLink } from "@/components/admin/parts";
import { isMuted } from "@/components/admin/player-badges";
import { Panel } from "@/components/ui";
import { cn, timeAgo } from "@/lib/utils";
import { deleteMessage } from "@/server/admin/house";
import { muteUser } from "@/server/admin/players";
import { recentChat } from "@/server/admin/queries";

export const metadata = { title: "Chat" };
export const dynamic = "force-dynamic";

export default async function ChatPage() {
  const actor = await requireOperator();
  const messages = await recentChat(100);

  return (
    <div>
      <PageTitle title="Chat">
        <p className="max-w-xl text-sm text-ink-soft">
          The lobby, the live tables and open rooms. Private rooms aren&apos;t shown. A deleted
          message is gone for anyone who opens the chat after that.
        </p>
      </PageTitle>

      <Panel className="overflow-hidden p-0">
        {messages.length === 0 ? <Empty>Nobody has said anything yet.</Empty> : null}
        <ul className="divide-y divide-line/60">
          {messages.map((message) => (
            <li key={message.id} className="flex flex-wrap items-start gap-x-4 gap-y-2 px-4 py-3 text-sm">
              <div className="min-w-0 flex-1 basis-72">
                <p className="flex flex-wrap items-center gap-x-2">
                  <PlayerLink {...message} id={message.userId} />
                  <span className="text-xs text-ink-faint">
                    {message.roomName ?? (message.room === "lobby" ? "Lobby" : "At a live game")}, {timeAgo(message.createdAt)}
                  </span>
                </p>
                <p className={cn("mt-0.5 break-words pl-[30px]", message.deleted ? "text-ink-faint line-through" : "text-ink")}>
                  {message.body}
                </p>
              </div>

              <div className="flex gap-2">
                {message.deleted ? null : (
                  <ActionForm action={deleteMessage} fields={{ messageId: message.id }}>
                    <Submit>Delete</Submit>
                  </ActionForm>
                )}
                {message.userId === actor.id || message.role !== "player" ? null : isMuted(message) ? (
                  <p className="flex h-9 items-center text-xs font-bold text-coral-deep">Muted</p>
                ) : (
                  <ActionForm action={muteUser} fields={{ userId: message.userId, minutes: "30" }}>
                    <Submit>Mute 30 min</Submit>
                  </ActionForm>
                )}
              </div>
            </li>
          ))}
        </ul>
      </Panel>
    </div>
  );
}
