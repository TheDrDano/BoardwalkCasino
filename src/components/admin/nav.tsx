"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";

import { cn } from "@/lib/utils";

const PAGES = [
  { href: "/admin", label: "Overview" },
  { href: "/admin/users", label: "Players" },
  { href: "/admin/games", label: "Games", admin: true },
  { href: "/admin/bets", label: "Bets" },
  { href: "/admin/chat", label: "Chat" },
  { href: "/admin/browser", label: "Browsers" },
  { href: "/admin/email", label: "Email", admin: true },
  { href: "/admin/audit", label: "Log" },
];

export function PanelNav({ admin }: { admin: boolean }) {
  const path = usePathname();
  return (
    <nav aria-label="Panel" className="flex min-w-0 flex-1 items-center gap-1 overflow-x-auto">
      {PAGES.filter((page) => admin || !page.admin).map(({ href, label }) => {
        // "/" shows the overview too: the middleware serves it there.
        const here =
          href === "/admin" ? path === "/admin" || path === "/" : path.startsWith(href);
        return (
          <Link
            key={href}
            href={href}
            aria-current={here ? "page" : undefined}
            className={cn(
              "whitespace-nowrap rounded-lg px-3 py-1.5 text-sm font-bold transition-colors",
              here ? "bg-coral-wash text-coral-deep" : "text-ink-soft hover:bg-mist hover:text-ink",
            )}
          >
            {label}
          </Link>
        );
      })}
    </nav>
  );
}
