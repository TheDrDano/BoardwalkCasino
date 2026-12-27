"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";

import { useChannel, useRealtime, useWaitingText, type Message } from "@/components/realtime-provider";
import { Avatar, Button } from "@/components/ui";
import { cn, timeAgo } from "@/lib/utils";

/**
 * One room's messages and composer.
 *
 * ============================================================================
 * EVERY MESSAGE IS FILTERED ON `message.room`, NOT ON THE SUBSCRIPTION.
 * ============================================================================
 *
 * The provider hands every socket frame to every registered handler; the
 * channel argument only decides what the SERVER sends this connection. So a
 * player sitting at a poker table with the lobby rail open receives both rooms'
 * traffic on both handlers, and without this filter each box would show the
 * other's messages. Two chat boxes on screen at once is the normal case here,
 * not the edge case.
 *
 * Older lobby frames arrive with no `room` at all, so an absent room means the
 * lobby rather than "everywhere".
 */

export type ChatMessage = {
  id: string;
  userId: string;
  username: string;
  role: string;
  avatarHue: number;
  avatarKey: string | null;
  body: string;
  at: string;
};

export function ChatBox({
  room,
  signedIn,
  placeholder = "Message…",
  emptyLabel = "Say something.",
  className,
}: {
  /** The room slug, which is also its channel: "lobby", "holdem:<id>", "room:x". */
  room: string;
  signedIn: boolean;
  placeholder?: string;
  emptyLabel?: string;
  className?: string;
}) {
  const { send, status } = useRealtime();
  const waiting = useWaitingText();
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [draft, setDraft] = useState("");
  const [error, setError] = useState<string | null>(null);

  const scrollRef = useRef<HTMLDivElement>(null);
  /** Whether the reader is at the bottom; autoscroll only if so. */
  const pinnedRef = useRef(true);

  useChannel(room, (message: Message) => {
    const of = (message.room as string | undefined) ?? "lobby";

    switch (message.t) {
      case "chat:history":
        if (of !== room) return;
        setMessages(message.messages as ChatMessage[]);
        break;
      case "chat":
        if (of !== room) return;
        setMessages((current) => [...current, message.message as ChatMessage].slice(-120));
        break;
      case "error":
        setError(String(message.message));
        setTimeout(() => setError(null), 3_000);
        break;
    }
  });

  // Ask for this room's backlog whenever the room changes. The lobby's arrives
  // unprompted at connect; every other room has to be requested, and asking for
  // the lobby a second time is one cheap query rather than a special case.
  useEffect(() => {
    if (status !== "open") return;
    setMessages([]);
    send({ t: "chat:history", room });
  }, [room, status, send]);

  // Autoscroll, but ONLY when the reader is already at the bottom. Yanking the
  // view down while someone is reading back through the log is the single most
  // annoying thing a chat box can do.
  useEffect(() => {
    const element = scrollRef.current;
    if (!element || !pinnedRef.current) return;
    element.scrollTop = element.scrollHeight;
  }, [messages]);

  const onScroll = () => {
    const element = scrollRef.current;
    if (!element) return;
    pinnedRef.current = element.scrollHeight - element.scrollTop - element.clientHeight < 60;
  };

  const submit = (event: React.FormEvent) => {
    event.preventDefault();
    const body = draft.trim();
    if (!body) return;
    send({ t: "chat", room, body });
    setDraft("");
    pinnedRef.current = true;
  };

  return (
    <div className={cn("flex min-h-0 flex-col", className)}>
      <div ref={scrollRef} onScroll={onScroll} className="flex-1 space-y-2 overflow-y-auto p-3">
        {messages.length === 0 ? (
          <p className="pt-8 text-center text-xs text-ink-faint">
            {status === "open" ? emptyLabel : waiting}
          </p>
        ) : (
          messages.map((message) => (
            <div key={message.id} className="flex gap-2">
              <Avatar
                name={message.username}
                hue={message.avatarHue}
                avatarKey={message.avatarKey}
                size={24}
              />
              <div className="min-w-0 flex-1">
                <p className="flex items-baseline gap-1.5">
                  <span
                    className={cn(
                      "truncate text-xs font-bold",
                      message.role === "player" ? "text-ink-soft" : "text-sunshine-deep",
                    )}
                  >
                    {message.username}
                  </span>
                  <span className="shrink-0 text-[10px] text-ink-faint">{timeAgo(message.at)}</span>
                </p>
                {/* Rendered as text, never as HTML. */}
                <p className="break-words text-sm text-ink/90">{message.body}</p>
              </div>
            </div>
          ))
        )}
      </div>

      {error ? (
        <p className="border-t border-berry/30 bg-berry/10 px-3 py-2 text-xs font-bold text-berry">
          {error}
        </p>
      ) : null}

      {signedIn ? (
        <form onSubmit={submit} className="flex gap-2 border-t border-line/70 p-2">
          <input
            value={draft}
            onChange={(event) => setDraft(event.target.value)}
            maxLength={240}
            placeholder={status === "open" ? placeholder : waiting}
            disabled={status !== "open"}
            className="min-w-0 flex-1 rounded-lg border border-line bg-sand/70 px-3 py-2 text-sm outline-none focus:border-sea/50 disabled:opacity-50"
          />
          <Button type="submit" className="px-3 py-2" disabled={status !== "open" || !draft.trim()}>
            Send
          </Button>
        </form>
      ) : (
        <div className="border-t border-line/70 p-3">
          <Link href="/register">
            <Button className="w-full">Sign up to chat</Button>
          </Link>
        </div>
      )}
    </div>
  );
}
