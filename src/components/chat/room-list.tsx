"use client";

import { useEffect, useState } from "react";

import { Icon } from "@/components/icons";
import { useChannel, useRealtime, type Message } from "@/components/realtime-provider";
import { Button } from "@/components/ui";
import { NAME_MAX, VISIBILITIES, VISIBILITY_LABELS, validateRoom } from "@shared/rooms.mjs";
import { cn } from "@/lib/utils";

/**
 * The room browser: what exists, what you are in, and how to make another.
 *
 * Closed rooms you are not a member of never reach this list — the server does
 * not send them. A padlocked entry for a room you cannot see has already given
 * away the two things worth hiding, that it exists and what it is called.
 */

type Room = {
  slug: string;
  name: string;
  visibility: string;
  joined: boolean;
  owner: boolean;
  members: number;
  lastMessageAt: string | null;
};

const VISIBILITY_ICON: Record<string, "shield" | "lock" | "users"> = {
  open: "users",
  password: "lock",
  closed: "shield",
};

export function RoomList({
  current,
  onOpen,
}: {
  current: string;
  onOpen: (slug: string) => void;
}) {
  const { send, status } = useRealtime();
  const [rooms, setRooms] = useState<Room[]>([]);
  const [making, setMaking] = useState(false);
  const [note, setNote] = useState<string | null>(null);

  /** Slug awaiting a password, once the server has told us one is needed. */
  const [unlocking, setUnlocking] = useState<string | null>(null);
  const [password, setPassword] = useState("");

  useChannel("lobby", (message: Message) => {
    if (message.t === "chat:rooms") setRooms(message.rooms as Room[]);
    if (message.t === "chat:joined") {
      setUnlocking(null);
      setPassword("");
      onOpen(String(message.room));
    }
    if (message.t === "chat:invited") {
      setNote(`Invited ${String(message.username)}.`);
      setTimeout(() => setNote(null), 3_000);
    }
  });

  useEffect(() => {
    if (status === "open") send({ t: "chat:rooms" });
  }, [status, send]);

  return (
    <div className="flex min-h-0 flex-col">
      <div className="flex-1 space-y-1 overflow-y-auto p-2">
        <button
          type="button"
          onClick={() => onOpen("lobby")}
          className={cn(
            "flex w-full items-center gap-2 rounded-lg px-2 py-2 text-left",
            current === "lobby" ? "bg-mist" : "hover:bg-mist/60",
          )}
        >
          <Icon name="users" size={14} className="shrink-0 text-sea" />
          <span className="min-w-0 flex-1 truncate text-sm font-bold text-ink">Lobby</span>
          <span className="shrink-0 text-[10px] uppercase tracking-wide text-ink-faint">global</span>
        </button>

        {rooms.map((room) => (
          <div key={room.slug} className="space-y-1">
            <button
              type="button"
              onClick={() => (room.joined ? onOpen(room.slug) : setUnlocking(room.slug))}
              className={cn(
                "flex w-full items-center gap-2 rounded-lg px-2 py-2 text-left",
                current === room.slug ? "bg-mist" : "hover:bg-mist/60",
              )}
            >
              <Icon
                name={VISIBILITY_ICON[room.visibility] ?? "users"}
                size={14}
                className={cn("shrink-0", room.joined ? "text-sea" : "text-ink-faint")}
              />
              <span className="min-w-0 flex-1 truncate text-sm font-bold text-ink">{room.name}</span>
              <span className="shrink-0 text-[10px] text-ink-faint">{room.members}</span>
              {room.joined ? null : (
                <span className="shrink-0 text-[10px] font-bold uppercase text-sea">join</span>
              )}
            </button>

            {/* The password box only appears once you have chosen the room —
                an input on every row would make the list unreadable. */}
            {unlocking === room.slug && !room.joined ? (
              <form
                className="flex gap-1 px-2 pb-1"
                onSubmit={(event) => {
                  event.preventDefault();
                  send({ t: "chat:join", slug: room.slug, password });
                }}
              >
                {room.visibility === "password" ? (
                  <input
                    value={password}
                    onChange={(event) => setPassword(event.target.value)}
                    type="password"
                    placeholder="Room password"
                    className="min-w-0 flex-1 rounded-lg border border-line bg-sand/70 px-2 py-1.5 text-xs outline-none focus:border-sea/50"
                  />
                ) : null}
                <Button type="submit" className="px-3 py-1.5 text-xs">
                  Join
                </Button>
              </form>
            ) : null}

            {room.joined && current === room.slug ? (
              <RoomTools room={room} onLeave={() => onOpen("lobby")} />
            ) : null}
          </div>
        ))}
      </div>

      {note ? (
        <p className="border-t border-grass/30 bg-grass/10 px-3 py-2 text-xs font-bold text-grass">
          {note}
        </p>
      ) : null}

      <div className="border-t border-line/70 p-2">
        {making ? (
          <NewRoomForm onDone={() => setMaking(false)} />
        ) : (
          <Button
            variant="ghost"
            className="w-full text-xs"
            onClick={() => setMaking(true)}
            type="button"
          >
            New room
          </Button>
        )}
      </div>
    </div>
  );
}

/** Leave, and — for the owner of a closed room — the only way anyone gets in. */
function RoomTools({ room, onLeave }: { room: Room; onLeave: () => void }) {
  const { send } = useRealtime();
  const [invitee, setInvitee] = useState("");

  return (
    <div className="space-y-1 px-2 pb-2">
      {room.owner ? (
        <form
          className="flex gap-1"
          onSubmit={(event) => {
            event.preventDefault();
            if (!invitee.trim()) return;
            send({ t: "chat:invite", slug: room.slug, username: invitee.trim() });
            setInvitee("");
          }}
        >
          <input
            value={invitee}
            onChange={(event) => setInvitee(event.target.value)}
            placeholder="Invite by username"
            className="min-w-0 flex-1 rounded-lg border border-line bg-sand/70 px-2 py-1.5 text-xs outline-none focus:border-sea/50"
          />
          <Button type="submit" variant="ghost" className="px-2 py-1.5 text-xs">
            Invite
          </Button>
        </form>
      ) : null}

      <button
        type="button"
        onClick={() => {
          send({ t: "chat:leave", slug: room.slug });
          onLeave();
        }}
        className="text-[11px] font-bold text-ink-faint hover:text-berry"
      >
        Leave room
      </button>
    </div>
  );
}

function NewRoomForm({ onDone }: { onDone: () => void }) {
  const { send } = useRealtime();
  const [name, setName] = useState("");
  const [visibility, setVisibility] = useState("open");
  const [password, setPassword] = useState("");

  // The same validator the server runs, so a name it will refuse never gets
  // sent — see shared/rooms.mjs.
  const problem = validateRoom({ name, visibility, password });

  return (
    <form
      className="space-y-1.5"
      onSubmit={(event) => {
        event.preventDefault();
        if (problem) return;
        send({ t: "chat:create", name, visibility, password });
        onDone();
      }}
    >
      <input
        value={name}
        onChange={(event) => setName(event.target.value)}
        maxLength={NAME_MAX}
        placeholder="Room name"
        autoFocus
        className="w-full rounded-lg border border-line bg-sand/70 px-2 py-1.5 text-xs outline-none focus:border-sea/50"
      />
      <select
        value={visibility}
        onChange={(event) => setVisibility(event.target.value)}
        className="w-full rounded-lg border border-line bg-sand/70 px-2 py-1.5 text-xs outline-none"
      >
        {(VISIBILITIES as string[]).map((key) => (
          <option key={key} value={key}>
            {(VISIBILITY_LABELS as Record<string, string>)[key]}
          </option>
        ))}
      </select>
      {visibility === "password" ? (
        <input
          value={password}
          onChange={(event) => setPassword(event.target.value)}
          type="password"
          placeholder="Room password"
          className="w-full rounded-lg border border-line bg-sand/70 px-2 py-1.5 text-xs outline-none focus:border-sea/50"
        />
      ) : null}

      {/* Shown only once there is something to be wrong about, so an empty form
          does not open with an error on it. */}
      {name.trim() && problem ? <p className="text-[11px] text-berry">{problem}</p> : null}

      <div className="flex gap-1">
        <Button type="submit" className="flex-1 px-2 py-1.5 text-xs" disabled={Boolean(problem)}>
          Create
        </Button>
        <button
          type="button"
          onClick={onDone}
          className="px-2 text-[11px] font-bold text-ink-faint hover:text-ink"
        >
          Cancel
        </button>
      </div>
    </form>
  );
}
