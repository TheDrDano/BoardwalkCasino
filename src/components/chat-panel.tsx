"use client";

import { useState } from "react";

import { ChatBox } from "@/components/chat/chat-box";
import { RoomList } from "@/components/chat/room-list";
import { useChannel, useRealtime, type Message } from "@/components/realtime-provider";
import { Avatar, Chips, Multiplier } from "@/components/ui";
import { GAMES_BY_KEY } from "@/lib/games";
import { cn } from "@/lib/utils";

type FeedEntry = {
  id: string;
  game: string;
  username: string;
  avatarHue: number;
  avatarKey: string | null;
  stake: number;
  multiplier: number;
  payout: number;
  profit: number;
  at: string;
};

/**
 * The side rail: chat, the room browser, and the live bet ticker.
 *
 * The rail owns which room is open; the message list and composer live in
 * `ChatBox`, which the live-game pages mount as well. One implementation, two
 * places on screen at once — see the comment there about why every frame is
 * filtered on its room.
 */
export function ChatPanel({ signedIn, onClose }: { signedIn: boolean; onClose?: () => void }) {
  const { online } = useRealtime();
  const [tab, setTab] = useState<"chat" | "rooms" | "feed">("chat");
  const [room, setRoom] = useState("lobby");
  const [roomName, setRoomName] = useState("Lobby");
  const [feed, setFeed] = useState<FeedEntry[]>([]);

  useChannel("lobby", (message: Message) => {
    switch (message.t) {
      case "hello":
        setFeed(message.feed as FeedEntry[]);
        break;
      case "feed:add":
        setFeed((current) => [message.entry as FeedEntry, ...current].slice(0, 40));
        break;
      case "chat:rooms": {
        // Keeps the header honest after a rename, and after leaving a room
        // from another tab.
        const rooms = message.rooms as Array<{ slug: string; name: string; joined: boolean }>;
        const open = rooms.find((entry) => entry.slug === room);
        if (room !== "lobby" && !open?.joined) {
          setRoom("lobby");
          setRoomName("Lobby");
        } else if (open) {
          setRoomName(open.name);
        }
        break;
      }
    }
  });

  const openRoom = (slug: string) => {
    setRoom(slug);
    if (slug === "lobby") setRoomName("Lobby");
    setTab("chat");
  };

  return (
    <div className="flex h-full flex-col">
      <div className="flex items-center gap-1 border-b border-line/70 p-2">
        {(["chat", "rooms", "feed"] as const).map((key) => (
          <button
            key={key}
            type="button"
            onClick={() => setTab(key)}
            className={cn(
              "flex-1 rounded-lg px-2 py-1.5 text-xs font-bold uppercase tracking-wide transition-colors",
              tab === key ? "bg-mist text-ink" : "text-ink-faint hover:text-ink-soft",
            )}
          >
            {key === "chat" ? `Chat · ${online}` : key === "rooms" ? "Rooms" : "Bets"}
          </button>
        ))}
        {onClose ? (
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg px-2 py-1.5 text-xs font-bold text-ink-faint hover:text-ink"
          >
            Close
          </button>
        ) : null}
      </div>

      {/* Which room you are talking in, whenever it is not the obvious one. */}
      {tab === "chat" && room !== "lobby" ? (
        <button
          type="button"
          onClick={() => setTab("rooms")}
          className="flex items-center gap-1.5 border-b border-line/70 bg-mist/50 px-3 py-1.5 text-left text-[11px] font-bold text-ink-soft hover:text-ink"
        >
          <span className="min-w-0 flex-1 truncate">{roomName}</span>
          <span className="shrink-0 text-ink-faint">switch</span>
        </button>
      ) : null}

      {tab === "chat" ? (
        <ChatBox
          key={room}
          room={room}
          signedIn={signedIn}
          className="flex-1"
          emptyLabel={room === "lobby" ? "Say something." : "Nobody has said anything yet."}
        />
      ) : tab === "rooms" ? (
        <RoomList current={room} onOpen={openRoom} />
      ) : (
        <div className="flex-1 space-y-2 overflow-y-auto p-3">
          {feed.length === 0 ? (
            <p className="pt-8 text-center text-xs text-ink-faint">No bets yet.</p>
          ) : (
            feed.map((entry) => (
              <div
                key={entry.id}
                className="animate-rise flex items-center gap-2 rounded-lg border border-line/50 bg-sand/40 px-2 py-1.5"
              >
                <Avatar
                  name={entry.username}
                  hue={entry.avatarHue}
                  avatarKey={entry.avatarKey}
                  size={22}
                />
                <div className="min-w-0 flex-1">
                  <p className="truncate text-xs font-bold text-ink-soft">{entry.username}</p>
                  <p className="truncate text-[10px] text-ink-faint">
                    {GAMES_BY_KEY[entry.game]?.name ?? entry.game}
                  </p>
                </div>
                <div className="text-right">
                  <Multiplier value={entry.multiplier} className="block text-xs" />
                  <Chips
                    credits={entry.profit}
                    showSign
                    compact
                    className={cn("text-[11px]", entry.profit > 0 ? "text-grass" : "text-ink-faint")}
                  />
                </div>
              </div>
            ))
          )}
        </div>
      )}
    </div>
  );
}
