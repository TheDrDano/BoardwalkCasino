import type { Metadata } from "next";

import { MyBrowser } from "@/components/browser/my-browser";
import { TOKENS_PER_MINUTE } from "@shared/browser-policy.mjs";

export const metadata: Metadata = {
  title: "Browser",
  description: "Your own browser, running on the casino's machine.",
};

export default function BrowserPage() {
  return (
    <div className="mx-auto max-w-2xl px-3 py-6 sm:px-5">
      <h1 className="sign-text mb-1 text-3xl font-black text-coral">Browser</h1>
      <p className="mb-6 max-w-xl text-sm leading-relaxed text-ink-soft">
        A real browser that runs on the casino&apos;s machine instead of yours. It costs{" "}
        {TOKENS_PER_MINUTE} tokens a minute.
      </p>
      <MyBrowser />
    </div>
  );
}
