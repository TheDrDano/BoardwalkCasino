"use client";

import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from "react";

import { api, ApiFailure } from "@/lib/api";

/** What the site knows about the signed-in player. From GET /api/session. */
export type SessionUser = {
  id: string;
  username: string;
  role: string;
  balance: number;
  avatarHue: number;
  avatarKey: string | null;
  totalWagered: number;
  levelOverride: number | null;
};

type SessionValue = {
  /** `offline` means the home server can't be reached. The pages themselves still load. */
  status: "loading" | "ready" | "offline";
  user: SessionUser | null;
  /** Whether this site has Google sign-in set up. */
  google: boolean;
  refresh: () => Promise<void>;
};

const SessionContext = createContext<SessionValue | null>(null);

/**
 * Asks the home server who is signed in, once per page load.
 *
 * The pages are the same files for everyone, so who you are always comes from here and never
 * from the HTML.
 */
export function SessionProvider({ children }: { children: ReactNode }) {
  const [state, setState] = useState<Omit<SessionValue, "refresh">>({
    status: "loading",
    user: null,
    google: false,
  });

  const refresh = useCallback(async () => {
    try {
      const data = await api<{ user: SessionUser | null; google: boolean }>("/api/session");
      setState({ status: "ready", ...data });
    } catch (error) {
      // Any other failure still means the server answered.
      const offline = error instanceof ApiFailure && error.offline;
      setState((current) => ({ ...current, status: offline ? "offline" : "ready" }));
    }
  }, []);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  // Comes back by itself when the server does.
  useEffect(() => {
    if (state.status !== "offline") return;
    const timer = setInterval(() => void refresh(), 15_000);
    return () => clearInterval(timer);
  }, [state.status, refresh]);

  return <SessionContext.Provider value={{ ...state, refresh }}>{children}</SessionContext.Provider>;
}

export function useSession(): SessionValue {
  const value = useContext(SessionContext);
  if (!value) throw new Error("useSession must be used inside <SessionProvider>");
  return value;
}
