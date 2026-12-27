"use client";

import Link from "next/link";

import { BrowserPanel } from "@/components/browser/browser-panel";
import { useSession } from "@/components/session";
import { Loading, Panel } from "@/components/ui";
import { useApi } from "@/lib/use-api";

type MyBrowser = {
  origin: string;
  session: { slot: string; expiresAt: string; tokensSpent: number } | null;
};

export function MyBrowser() {
  const { user, status } = useSession();
  if (status !== "ready") return <Loading />;
  if (user) return <Rental />;

  return (
    <Panel className="text-center text-sm text-ink-soft">
      <Link href="/register" className="font-bold text-sea-deep hover:underline">
        Make an account
      </Link>{" "}
      to get a browser.
    </Panel>
  );
}

function Rental() {
  const { data, error, reload } = useApi<MyBrowser>("/api/my-browser");
  if (!data) return <Loading error={error} />;
  return <BrowserPanel origin={data.origin} existing={data.session} onChange={reload} />;
}
