"use client";

import { useState } from "react";

import { ChatBox } from "@/components/chat/chat-box";
import { Icon } from "@/components/icons";
import { Panel } from "@/components/ui";
import { cn } from "@/lib/utils";

/**
 * The chat attached to a live game.
 *
 * ============================================================================
 * NO MEMBERSHIP, NO PASSWORD, NO ROOM ROW. THE CHANNEL IS THE PERMISSION.
 * ============================================================================
 *
 * The room slug here IS the game's realtime channel — "crash", "holdem:<id>" —
 * so the set of people who can talk is exactly the set of people the server is
 * already sending the game to, spectators included. Nothing extra is stored and
 * nothing extra can drift out of step with who is actually at the table. See
 * realtime/chat.mjs.
 *
 * Collapsed by default on narrow screens, because on a phone a poker table and
 * a chat log cannot both be usefully on screen at once.
 */
export function TableChat({
  room,
  signedIn,
  label = "Table chat",
  className,
}: {
  room: string;
  signedIn: boolean;
  label?: string;
  className?: string;
}) {
  const [open, setOpen] = useState(false);

  return (
    <Panel className={cn("flex flex-col overflow-hidden p-0", className)}>
      <button
        type="button"
        onClick={() => setOpen((current) => !current)}
        className="flex items-center gap-2 border-b border-line/70 px-3 py-2 text-left lg:cursor-default"
      >
        <Icon name="chat" size={14} className="shrink-0 text-sea" />
        <span className="flex-1 text-xs font-black uppercase tracking-wider text-ink-faint">
          {label}
        </span>
        <Icon
          name={open ? "caretDown" : "caretUp"}
          size={14}
          className="shrink-0 text-ink-faint lg:hidden"
        />
      </button>

      {/* Always mounted from `lg` up, foldable below it. Mounting it means the
          backlog is already there when a phone user opens it. */}
      <div className={cn("min-h-0 flex-1 flex-col", open ? "flex" : "hidden lg:flex")}>
        <ChatBox
          room={room}
          signedIn={signedIn}
          className="h-[22rem] lg:h-full"
          placeholder="Say something at the table…"
          emptyLabel="Quiet table."
        />
      </div>
    </Panel>
  );
}
