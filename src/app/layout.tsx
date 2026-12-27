import type { Metadata, Viewport } from "next";

import { SiteChrome } from "@/components/site-chrome";
import { RealtimeProvider } from "@/components/realtime-provider";
import { currentUser } from "@/server/auth";
import { isManageHost } from "@/server/host";

import "./globals.css";

export const metadata: Metadata = {
  title: {
    default: "BIG Studio — play-money casino",
    template: "%s · BIG Studio",
  },
  description:
    "Twenty games and four live multiplayer tables, played entirely with free tokens. No real money, no deposits, no cash out.",
  // src/app/icon.svg is picked up automatically by the App Router and served
  // at /icon.svg with the right <link>. These entries add the legacy path that
  // some crawlers and older browsers still request directly, and the manifest
  // name for an installed shortcut.
  icons: {
    icon: [
      { url: "/icon.svg", type: "image/svg+xml" },
      { url: "/favicon.svg", type: "image/svg+xml" },
    ],
    apple: [{ url: "/icon.svg" }],
  },
  applicationName: "BIG Studio",

  // NOINDEX ACROSS THE WHOLE SITE.
  //
  // This is a play-money toy, but it looks exactly like a real casino, and a
  // real casino's search result is a regulated thing in most of the world.
  // There is nothing to gain from ranking and a lot to explain if it does.
  robots: { index: false, follow: false },
};

export const viewport: Viewport = {
  themeColor: "#12101a",
  // The lobby and every game board are designed to fit a phone; letting the
  // page zoom is still allowed, because pinning user-scalable=no breaks
  // accessibility for the sake of a native-app feel nobody asked for.
  width: "device-width",
  initialScale: 1,
};

export default async function RootLayout({ children }: { children: React.ReactNode }) {
  // Read once here and pass down, rather than every component calling it. It is
  // `cache()`d per render, but the socket needs the answer before anything else
  // paints.
  const user = await currentUser();

  // The operator panel is the SAME image on a different hostname. Without this
  // the casino's header, token balance, chat rail and nav render on it — and
  // every one of those nav links 404s there.
  const manage = await isManageHost();

  // NOTE: there is no verification gate here any more, and there must not be
  // one. It used to redirect unverified accounts to /verify, which stopped
  // somebody browsing and stopped nothing else — server actions and API routes
  // never render this layout, so bets and browsers were still reachable by
  // ignoring the redirect.
  //
  // The account is now created only once the emailed code comes back (see
  // src/server/signup.ts), so an unverified account cannot exist and there is
  // nothing left to gate.


  return (
    <html lang="en">
      <body className="min-h-dvh">
        {/*
          NO WEBSOCKET ON THE OPERATOR HOSTNAME. Caddy 404s /ws there on
          purpose, so a provider that tried would sit in a reconnect-backoff
          loop forever behind a panel that has no use for it.
        */}
        <RealtimeProvider
          signedIn={Boolean(user) && !manage}
          initialBalance={user?.balance ?? 0}
          initialWagered={user?.totalWagered ?? 0}
        >
          <SiteChrome
            bare={manage}
            user={
              user
                ? {
                    id: user.id,
                    username: user.displayName,
                    role: user.role,
                    balance: user.balance,
                    avatarHue: user.avatarHue,
                    avatarKey: user.avatarKey,
                    totalWagered: user.totalWagered,
                    levelOverride: user.levelOverride,
                  }
                : null
            }
          >
            {children}
          </SiteChrome>
        </RealtimeProvider>
      </body>
    </html>
  );
}
