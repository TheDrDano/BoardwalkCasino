"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";

import { Icon, type IconName } from "@/components/icons";
import { cn } from "@/lib/utils";

const PAGES: Array<{ href: string; label: string; icon: IconName; admin?: boolean }> = [
  { href: "/manage", label: "Overview", icon: "grid" },
  { href: "/manage/users", label: "Players", icon: "users" },
  { href: "/manage/games", label: "Games", icon: "dice", admin: true },
  { href: "/manage/bets", label: "Bets", icon: "chips" },
  { href: "/manage/chat", label: "Chat", icon: "chat" },
  { href: "/manage/browser", label: "Browsers", icon: "globe" },
  { href: "/manage/email", label: "Email", icon: "bell", admin: true },
  { href: "/manage/audit", label: "Log", icon: "shield" },
];

/** Down the side with room for it, and otherwise a row to swipe through. */
export function PanelNav({ admin }: { admin: boolean }) {
  const path = usePathname();
  return (
    <nav aria-label="Panel" className="flex gap-1 overflow-x-auto max-lg:pb-2 lg:flex-col">
      {PAGES.filter((page) => admin || !page.admin).map(({ href, label, icon }) => {
        const here = href === "/manage" ? path === href : path.startsWith(href);
        return (
          <Link
            key={href}
            href={href}
            aria-current={here ? "page" : undefined}
            className={cn(
              "flex items-center gap-2.5 whitespace-nowrap rounded-xl px-3 py-2 text-sm font-bold transition-colors",
              here ? "bg-coral text-white" : "text-ink-soft hover:bg-mist hover:text-ink",
            )}
          >
            <Icon name={icon} size={18} className="max-sm:hidden" />
            {label}
          </Link>
        );
      })}
    </nav>
  );
}
