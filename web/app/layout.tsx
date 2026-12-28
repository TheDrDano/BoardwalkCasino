import type { Metadata, Viewport } from "next";

import { SiteShell } from "@/components/site-shell";

import { THEME_SCRIPT } from "@/lib/theme-script";

import "@/app/globals.css";

export const metadata: Metadata = {
  title: { default: "Boardwalk Casino", template: "%s · Boardwalk Casino" },
  description:
    "Card games, roulette, slots and live tables, played with free tokens. No deposits and no cash out.",
  applicationName: "Boardwalk Casino",
  icons: { icon: "/favicon.svg", apple: "/favicon.svg" },
  // It's a play-money toy that looks like a real casino, and those are regulated almost
  // everywhere. There's nothing to gain from being found.
  robots: { index: false, follow: false },
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" suppressHydrationWarning>
      <head>
        <script dangerouslySetInnerHTML={{ __html: THEME_SCRIPT }} />
        {/* Shows a banner when maintenance is planned for the casino on the status page. That
            address also has to be allowed in public/_headers. */}
        <script src="https://status.cdworks.us/banner.js" data-sites="boardwalk-casino" defer />
      </head>
      <body className="min-h-dvh">
        <SiteShell>{children}</SiteShell>
      </body>
    </html>
  );
}
