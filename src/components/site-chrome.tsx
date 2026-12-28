"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useState, type ReactNode } from "react";

import { ChatPanel } from "@/components/chat-panel";
import { useRealtime } from "@/components/realtime-provider";
import { useSession } from "@/components/session";
import { Chat, Logo } from "@/components/icons";
import { Icon } from "@/components/icons";
import { LevelPip } from "@/components/level-badge";
import { ThemeButton } from "@/components/theme-button";
import { Avatar, Button, Chips } from "@/components/ui";
import { setTheme, useTheme, type Theme } from "@/lib/theme";
import { MOTION_LABELS, MOTIONS, setMotion, useMotion, type Motion } from "@/lib/motion";
import { cn } from "@/lib/utils";
import { MAKER } from "@shared/maker.mjs";

/**
 * The frame every page sits in: header, nav, live chat rail.
 *
 * Client-side because the balance and the presence count come off the
 * WebSocket and change several times a second. The user prop is the
 * server-rendered starting point, so the header is correct on first paint
 * rather than flashing a signed-out state while the socket connects.
 */

/**
 * The nav, shared by the desktop row and the phone bar.
 *
 * ==========================================================================
 * THERE WAS NO NAVIGATION AT ALL ON A PHONE.
 * ==========================================================================
 *
 * The row below is hidden on small screens, and nothing replaced it under that
 * breakpoint — so on a phone every page had a logo, a balance, and no way to
 * reach any other page. Not just the browser: the lobby, the games, the
 * rewards, all of it, reachable only by typing a URL.
 *
 * The bar at the bottom of this file is the fix. A bottom bar rather than a
 * hamburger because these six are the whole site and they should be one thumb
 * away, not behind a menu.
 */
const NAV = [
  { href: "/", label: "Lobby", short: "Lobby", icon: "grid" as const },
  { href: "/games", label: "Solo games", short: "Solo", icon: "dice" as const },
  { href: "/live", label: "Live tables", short: "Live", icon: "cards" as const },
  { href: "/rewards", label: "Rewards", short: "Rewards", icon: "ticket" as const },
  { href: "/leaderboard", label: "Leaders", short: "Leaders", icon: "trophy" as const },
  { href: "/browser", label: "Browser", short: "Browser", icon: "globe" as const },
];

/** A game belongs to the page it's listed on. */
function isHere(href: string, pathname: string) {
  if (href === "/") return pathname === "/";
  return pathname.startsWith(href) || (href === "/games" && pathname.startsWith("/play/"));
}

export function SiteChrome({ children }: { children: ReactNode }) {
  const { user, status: session } = useSession();
  const { balance, online, status, totalWagered } = useRealtime();
  const pathname = usePathname();
  const [chatOpen, setChatOpen] = useState(false);

  // The level bar used to be server-rendered only, so it sat still until you
  // reloaded — you could climb a level mid-session and never see it.
  const wagered = Math.max(totalWagered, user?.totalWagered ?? 0);

  return (
    <div className="flex min-h-dvh flex-col">
      <header className="sticky top-0 z-40 border-b-2 border-line bg-sand/88 backdrop-blur-xl">
        <div className="mx-auto flex h-14 max-w-[1800px] items-center gap-2 lg:gap-3 px-3 sm:px-5">
          <Link href="/" className="flex shrink-0 items-center gap-2">
            <Logo size={26} className="text-coral" />
            <span className="sign-text hidden text-lg font-black tracking-tight text-coral sm:inline">
              BOARDWALK
            </span>
          </Link>

          <nav className="hidden items-center gap-0.5 lg:flex">
            {NAV.map((item) => {
              const active = isHere(item.href, pathname);
              return (
                <Link
                  key={item.href}
                  href={item.href}
                  className={cn(
                    "inline-flex items-center gap-1.5 whitespace-nowrap rounded-xl px-2 py-2 text-sm font-bold transition-colors xl:px-3",
                    active ? "bg-coral-wash text-coral-deep" : "text-ink-soft hover:bg-mist hover:text-ink",
                  )}
                  aria-current={active ? "page" : undefined}
                >
                  <Icon name={item.icon} size={16} className="hidden xl:block" />
                  {item.label}
                </Link>
              );
            })}
          </nav>

          <div className="flex-1" />

          <span
            className="hidden items-center gap-1.5 text-xs font-bold text-ink-faint sm:inline-flex lg:hidden xl:inline-flex"
            title={`${online} players connected`}
          >
            <span
              className={cn(
                "h-1.5 w-1.5 rounded-full",
                status === "open" ? "animate-pulse-glow bg-grass" : "bg-line-strong",
              )}
            />
            {online}
          </span>

          {user ? (
            <>
              <Link
                href="/me"
                className="flex items-center gap-2 rounded-xl border border-sunshine/25 bg-sunshine/8 px-3 py-1.5 transition-colors hover:border-sunshine/50"
              >
                <Chips credits={balance} className="text-sm text-ink" compact />
              </Link>

              {/* Links to the ladder, not the profile: the question a level
                  badge provokes is "what does this get me", and that is a page. */}
              <Link href="/levels" className="hidden shrink-0 sm:block">
                <LevelPip totalWagered={wagered} levelOverride={user.levelOverride} />
              </Link>

              <Link href="/me" className="shrink-0" aria-label="Your account">
                <Avatar name={user.username} hue={user.avatarHue} avatarKey={user.avatarKey} size={32} />
              </Link>
            </>
          ) : session !== "ready" ? (
            // Don't offer "Sign in" to someone who may turn out to be signed in.
            <span className="h-9 w-28" aria-hidden />
          ) : (
            <div className="flex items-center gap-2">
              <Link href="/login">
                <Button variant="ghost" className="whitespace-nowrap px-3 py-2 text-xs">
                  Sign in
                </Button>
              </Link>
              <Link href="/register">
                <Button className="whitespace-nowrap px-3 py-2 text-xs">Get 5,000 tokens</Button>
              </Link>
            </div>
          )}

          <ThemeButton className="hidden sm:block" />
          <button
            type="button"
            onClick={() => setChatOpen((open) => !open)}
            className={cn(
              "rounded-xl border px-2.5 py-2 transition-colors",
              chatOpen
                ? "border-sea/50 bg-sea/10 text-sea"
                : "border-line bg-mist text-ink-faint hover:text-ink",
            )}
            aria-label={chatOpen ? "Hide chat" : "Show chat"}
            aria-pressed={chatOpen}
          >
            <Chat size={18} />
          </button>
        </div>
      </header>

      <div className="flex flex-1">
        <main className="min-w-0 flex-1">
          {children}
        </main>

        {chatOpen ? (
          <aside className="hidden w-80 shrink-0 border-l border-line/70 bg-sand/60 lg:block">
            <div className="sticky top-14 h-[calc(100dvh-3.5rem)]">
              <ChatPanel signedIn={Boolean(user)} />
            </div>
          </aside>
        ) : null}
      </div>

      {/* On a phone the rail becomes a sheet — a 320px sidebar next to a game
          board leaves neither of them usable. */}
      {chatOpen ? (
        <div className="fixed inset-x-0 bottom-0 top-14 z-50 bg-sand/95 backdrop-blur-xl lg:hidden">
          <ChatPanel signedIn={Boolean(user)} onClose={() => setChatOpen(false)} />
        </div>
      ) : null}

      {/* ------------------------------------------------------- phone nav */}
      {/*
        Fixed to the bottom, below `lg`, where the desktop row is hidden.

        `pb-[env(safe-area-inset-bottom)]` keeps it clear of the home indicator
        on an iPhone; without it the last few pixels of the bar sit under the
        system gesture area and the right-hand item is hard to hit.

        The space below the footer is what stops the bar covering the last
        line of every page.
      */}
      <nav
        className="fixed inset-x-0 bottom-0 z-40 border-t-2 border-line bg-paper/95 backdrop-blur lg:hidden"
        style={{ paddingBottom: "env(safe-area-inset-bottom)" }}
      >
        <div className="mx-auto grid max-w-lg grid-cols-6">
          {NAV.map((item) => {
            const active = isHere(item.href, pathname);

            return (
              <Link
                key={item.href}
                href={item.href}
                aria-current={active ? "page" : undefined}
                className={cn(
                  "flex flex-col items-center gap-1 px-1 py-2 text-[11px] font-bold transition-colors",
                  active ? "text-coral" : "text-ink-faint",
                )}
              >
                <Icon name={item.icon} size={19} />
                <span className="leading-none">{item.short}</span>
              </Link>
            );
          })}
        </div>
      </nav>

      {/* On a phone the bar covers the bottom of the window, so there's room for it below this. */}
      <footer className="border-t-2 border-line px-5 py-6 max-lg:pb-24">
        <div className="mx-auto flex max-w-[1800px] flex-col gap-2 text-xs text-ink-faint sm:flex-row sm:items-center sm:justify-between">
          <p>
            <strong className="text-ink-soft">Boardwalk Casino</strong>: play money only. No deposits,
            no withdrawals and no prizes. Tokens have no value.
          </p>
          <div className="flex flex-wrap gap-x-4 gap-y-1">
            {/* The header's level pip links here too, but it is hidden on
                narrow screens — this is the only way in on a phone. */}
            <Link href="/levels" className="hover:text-ink">
              Levels
            </Link>
            <Link href="/about" className="hover:text-ink">
              About
            </Link>
            <ThemeChoice />
            <MotionChoice />
            <span>
              A{" "}
              <a href={MAKER.url} target="_blank" rel="noopener" className="font-bold underline hover:text-ink">
                {MAKER.name}
              </a>{" "}
              project
            </span>
          </div>
        </div>
      </footer>
    </div>
  );
}

function MotionChoice() {
  const chosen = useMotion();
  useEffect(() => {
    document.documentElement.dataset.motion = chosen;
  }, [chosen]);

  return (
    <label className="hover:text-ink">
      Animations:{" "}
      <select
        value={chosen}
        onChange={(event) => setMotion(event.target.value as Motion)}
        className="cursor-pointer rounded bg-transparent font-bold underline [&>option]:bg-paper"
      >
        {MOTIONS.map((one) => (
          <option key={one} value={one}>
            {MOTION_LABELS[one]}
          </option>
        ))}
      </select>
    </label>
  );
}

function ThemeChoice() {
  const chosen = useTheme();
  return (
    <label className="hover:text-ink">
      Look:{" "}
      <select
        value={chosen}
        onChange={(event) => setTheme(event.target.value as Theme)}
        className="cursor-pointer rounded bg-transparent font-bold underline [&>option]:bg-paper"
      >
        <option value="day">Day</option>
        <option value="night">Night</option>
      </select>
    </label>
  );
}
