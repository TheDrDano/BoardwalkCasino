import type { Metadata } from "next";

import { BrowserPanel } from "@/components/browser/browser-panel";
import { Page, PageHero } from "@/components/page";

export const metadata: Metadata = {
  title: "Browser",
  description: "Your own browser, running on the casino's machine.",
};

export default function BrowserPage() {
  return (
    <Page>
      <PageHero
        title="Your browser"
        lead="A real browser that runs on the casino's machine instead of yours. Leave, come back on another device, and it's as you left it."
      />
      <BrowserPanel />
    </Page>
  );
}
