"use client";

import type { ReactNode } from "react";

import { RealtimeProvider } from "@/components/realtime-provider";
import { SessionProvider, useSession } from "@/components/session";
import { SiteChrome } from "@/components/site-chrome";
import { Button, Panel } from "@/components/ui";

/** What every page of the public site sits in. */
export function SiteShell({ children }: { children: ReactNode }) {
  return (
    <SessionProvider>
      <Connected>{children}</Connected>
    </SessionProvider>
  );
}

function Connected({ children }: { children: ReactNode }) {
  const { user, status } = useSession();
  return (
    <RealtimeProvider
      userId={user?.id ?? null}
      initialBalance={user?.balance ?? 0}
      initialWagered={user?.totalWagered ?? 0}
    >
      <SiteChrome>{status === "offline" ? <Offline /> : children}</SiteChrome>
    </RealtimeProvider>
  );
}

function Offline() {
  const { refresh } = useSession();
  return (
    <div className="mx-auto max-w-md px-4 py-20">
      <Panel className="p-7 text-center">
        <h1 className="sign-text text-2xl font-black text-coral">The casino is closed for a moment</h1>
        <p className="mt-2 text-sm leading-relaxed text-ink-soft">
          The game server can&apos;t be reached right now. Your tokens are safe. This page keeps
          checking and opens by itself when the server is back.
        </p>
        <Button className="mt-5" onClick={() => void refresh()}>
          Check now
        </Button>
      </Panel>
    </div>
  );
}
