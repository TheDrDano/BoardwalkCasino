import type { Metadata } from "next";
import { headers } from "next/headers";
import Link from "next/link";

import { BrowserPanel } from "@/components/browser/browser-panel";
import { Panel } from "@/components/ui";
import { currentUser } from "@/server/auth";
import { myBrowserSession } from "@/server/browser";
import { TOKENS_PER_MINUTE } from "@shared/browser-policy.mjs";

export const metadata: Metadata = {
  title: "Browser",
  description: "A private browser, on the boardwalk's own machine.",
};

export const dynamic = "force-dynamic";

export default async function BrowserPage() {
  const user = await currentUser();
  const session = user ? await myBrowserSession() : null;

  // The browser lives on its own hostname, so the link has to be absolute —
  // a relative path would point at the casino, which does not route /u/.
  const host = (await headers()).get("host") ?? "";
  const domain = host.split(":")[0]?.split(".").slice(-2).join(".") || "otmstudio.xyz";
  // ONE LABEL, HYPHENATED, like m-casino. Cloudflare's universal certificate
  // covers exactly one label under the apex, so `b-casino` works and
  // `browser.casino` would not.
  const origin = `https://b-casino.${domain}`;

  return (
    <div className="mx-auto max-w-2xl px-3 py-6 sm:px-5">
      <h1 className="sign-text mb-1 text-3xl font-black text-coral">Browser</h1>
      <p className="mb-6 max-w-xl text-sm leading-relaxed text-ink-soft">
        A real browser, running on the boardwalk&apos;s own machine rather than yours. You get
        your own, at your own address, rented by the minute for {TOKENS_PER_MINUTE} tokens.
      </p>

      {user ? (
        <BrowserPanel
          origin={origin}
          existing={
            session
              ? {
                  slot: session.slot,
                  expiresAt: session.expiresAt,
                  tokensSpent: session.tokensSpent,
                }
              : null
          }
        />
      ) : (
        <Panel className="text-center text-sm text-ink-soft">
          <Link href="/register" className="font-bold text-sea hover:underline">
            Make an account
          </Link>{" "}
          to get a browser.
        </Panel>
      )}
    </div>
  );
}
