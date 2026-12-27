"use client";

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
  type Dispatch,
  type SetStateAction,
} from "react";
import { useSession } from "@/components/session";

/**
 * The single WebSocket connection for the whole app.
 *
 * ============================================================================
 * ONE SOCKET, SHARED. NOT ONE PER COMPONENT.
 * ============================================================================
 *
 * Chat, the bet ticker, the presence count, the balance, Crash, live roulette,
 * Hold'em and live blackjack all ride the same connection, multiplexed by
 * channel. A socket per feature would mean five authentications, five
 * reconnect storms when the wifi blips, and five copies of the balance that
 * disagree.
 *
 * Components subscribe with `useChannel(name, handler)` — subscription is
 * reference-counted, so a page that mounts two Crash widgets sends one `sub`
 * and one `unsub`, and leaving the page actually stops the ticks.
 */

export type Message = { t: string; [key: string]: unknown };
type Handler = (message: Message) => void;

export type Me = {
  id: string;
  username: string;
  role: string;
  avatarHue: number;
  balance: number;
};

type RealtimeValue = {
  status: "connecting" | "open" | "closed" | "unauthorized";
  me: Me | null;
  balance: number;
  /** Lifetime turnover, which is what the level bar is derived from. */
  totalWagered: number;
  online: number;
  send: (message: Message) => void;
  subscribe: (channel: string, handler: Handler) => () => void;
  /** Local balance nudge, for HTTP bets that settle outside the socket. */
  setBalance: Dispatch<SetStateAction<number>>;
  /**
   * Local turnover nudge.
   *
   * Solo bets settle over HTTP, not the socket, so nothing would tell the
   * header that a level had been climbed until the next full page load. The
   * bet response carries the new turnover and the shell pushes it here.
   */
  setWagered: (wagered: number) => void;
};

const RealtimeContext = createContext<RealtimeValue | null>(null);

/** Reconnect backoff: 1s, 2s, 4s… capped at 15s, with jitter. */
const backoffFor = (attempt: number) =>
  Math.min(1000 * 2 ** attempt, 15_000) * (0.75 + Math.random() * 0.5);

export function RealtimeProvider({
  children,
  userId,
  initialBalance,
  initialWagered,
}: {
  children: ReactNode;
  /** Null while signed out, and until the session has loaded. */
  userId: string | null;
  initialBalance: number;
  initialWagered: number;
}) {
  const signedIn = userId !== null;
  const [status, setStatus] = useState<RealtimeValue["status"]>(
    signedIn ? "connecting" : "closed",
  );
  const [me, setMe] = useState<Me | null>(null);
  const [balance, setBalance] = useState(initialBalance);
  const [totalWagered, setWagered] = useState(initialWagered);
  const [online, setOnline] = useState(0);

  // The session arrives after the page does.
  useEffect(() => {
    setBalance(initialBalance);
    setWagered(initialWagered);
    setStatus(userId === null ? "closed" : "connecting");
  }, [userId, initialBalance, initialWagered]);

  const socketRef = useRef<WebSocket | null>(null);
  const attemptRef = useRef(0);
  const closedRef = useRef(false);

  /** channel -> subscriber count, so `unsub` only fires when the last one leaves. */
  const channelsRef = useRef(new Map<string, number>());
  /** channel/global handlers. */
  const handlersRef = useRef(new Set<{ channel: string; handler: Handler }>());

  const send = useCallback((message: Message) => {
    const socket = socketRef.current;
    if (socket?.readyState === WebSocket.OPEN) socket.send(JSON.stringify(message));
  }, []);

  useEffect(() => {
    if (!signedIn) return;

    closedRef.current = false;
    let reconnectTimer: ReturnType<typeof setTimeout>;

    const connect = () => {
      if (closedRef.current) return;

      // Same address as the page. The Worker passes it on to the realtime service at home.
      const url = `${location.protocol === "https:" ? "wss" : "ws"}://${location.host}/ws`;

      setStatus("connecting");

      let socket: WebSocket;
      try {
        socket = new WebSocket(url);
      } catch {
        reconnectTimer = setTimeout(connect, backoffFor(attemptRef.current++));
        return;
      }

      socketRef.current = socket;

      socket.onopen = () => {
        attemptRef.current = 0;
        setStatus("open");
        // Re-subscribe to everything this tab was watching. Without this a
        // reconnect leaves the page visually alive but permanently stale —
        // which looks exactly like the game having frozen.
        for (const channel of channelsRef.current.keys()) {
          socket.send(JSON.stringify({ t: "sub", channel }));
        }
      };

      socket.onmessage = (event) => {
        let message: Message;
        try {
          message = JSON.parse(event.data);
        } catch {
          return;
        }

        switch (message.t) {
          case "hello":
            setMe(message.user as Me);
            setBalance((message.user as Me).balance);
            setOnline(message.online as number);
            break;
          case "balance":
            setBalance(message.balance as number);
            // Live games settle over the socket, so this is where their
            // turnover arrives.
            if (typeof message.totalWagered === "number") setWagered(message.totalWagered);
            break;
          case "presence":
            setOnline(message.online as number);
            break;
          case "revoked":
            // The account was banned or deleted while this tab was open. A
            // reload is the honest response: every server component then
            // re-renders against the session that no longer exists, rather
            // than leaving a signed-in-looking page whose every action fails.
            closedRef.current = true;
            window.location.reload();
            break;
        }

        for (const entry of handlersRef.current) entry.handler(message);
      };

      socket.onclose = (event) => {
        socketRef.current = null;
        if (closedRef.current) return;

        // 401 from the upgrade: the session is gone or the account is banned.
        // Retrying that forever is a reconnect loop that never succeeds, so the
        // UI switches to a signed-out state instead.
        if (event.code === 1008 || event.code === 4001) {
          setStatus("unauthorized");
          return;
        }

        setStatus("closed");
        reconnectTimer = setTimeout(connect, backoffFor(attemptRef.current++));
      };

      socket.onerror = () => {
        socket.close();
      };
    };

    connect();

    return () => {
      closedRef.current = true;
      clearTimeout(reconnectTimer);
      socketRef.current?.close();
      socketRef.current = null;
    };
  }, [signedIn, userId]);

  const subscribe = useCallback(
    (channel: string, handler: Handler) => {
      const entry = { channel, handler };
      handlersRef.current.add(entry);

      const count = channelsRef.current.get(channel) ?? 0;
      channelsRef.current.set(channel, count + 1);
      if (count === 0) send({ t: "sub", channel });

      return () => {
        handlersRef.current.delete(entry);
        const remaining = (channelsRef.current.get(channel) ?? 1) - 1;
        if (remaining <= 0) {
          channelsRef.current.delete(channel);
          send({ t: "unsub", channel });
        } else {
          channelsRef.current.set(channel, remaining);
        }
      };
    },
    [send],
  );

  const value = useMemo<RealtimeValue>(
    () => ({ status, me, balance, totalWagered, online, send, subscribe, setBalance, setWagered }),
    [status, me, balance, totalWagered, online, send, subscribe],
  );

  return <RealtimeContext.Provider value={value}>{children}</RealtimeContext.Provider>;
}

export function useRealtime(): RealtimeValue {
  const value = useContext(RealtimeContext);
  if (!value) throw new Error("useRealtime must be used inside <RealtimeProvider>");
  return value;
}

/** Subscribes to a channel for as long as the component is mounted. */
export function useChannel(channel: string | null, handler: Handler) {
  const { subscribe } = useRealtime();
  const handlerRef = useRef(handler);
  handlerRef.current = handler;

  useEffect(() => {
    if (!channel) return;
    // The stable wrapper means a handler defined inline in a component body
    // does not tear down and re-establish the subscription on every render.
    return subscribe(channel, (message) => handlerRef.current(message));
  }, [channel, subscribe]);
}

/** What to say while there's no live connection. Signed out, there won't be one. */
export function useWaitingText(): string {
  const { user, status } = useSession();
  return status === "ready" && !user ? "Sign in to see it live" : "Connecting…";
}
