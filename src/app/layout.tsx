import type { Metadata, Viewport } from "next";

import { THEME_SCRIPT } from "@/lib/theme-script";

import "./globals.css";

/**
 * The home server shows one thing: the operator panel. Everything players see is in web/ and
 * comes from Cloudflare.
 */
export const metadata: Metadata = {
  title: { default: "Operator panel", template: "%s · Boardwalk Ops" },
  icons: { icon: "/favicon.svg" },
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
      </head>
      <body className="min-h-dvh">{children}</body>
    </html>
  );
}
