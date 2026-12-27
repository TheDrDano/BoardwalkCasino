import type { Metadata } from "next";
import Link from "next/link";

import { signOut } from "@/app/actions";
import { Logo } from "@/components/icons";
import { AuthError, currentUser, hasRole } from "@/server/auth";

export const metadata: Metadata = {
  title: { default: "Operations", template: "%s · BIG Studio Ops" },
  robots: { index: false, follow: false },
};

export const dynamic = "force-dynamic";

const NAV = [
  { href: "/admin", label: "Overview" },
  { href: "/admin/users", label: "Players" },
  { href: "/admin/games", label: "Games" },
  { href: "/admin/bets", label: "Bets" },
  { href: "/admin/browser", label: "Browser" },
  { href: "/admin/email", label: "Email" },
  { href: "/admin/audit", label: "Audit" },
];

/**
 * The operator panel's own chrome.
 *
 * ============================================================================
 * PUT CLOUDFLARE ACCESS IN FRONT OF m-casino.otmstudio.xyz.
 * ============================================================================
 *
 * This surface reads across every account on the instance. The role check below
 * and in every action is the real boundary, and Access is the outer door — but
 * a panel like this should not be a login form on the open internet. Same
 * arrangement as manage-charter and the other *-manage hostnames in the estate.
 */
export default async function AdminLayout({ children }: { children: React.ReactNode }) {
  const user = await currentUser();

  // NO GATE HERE ANY MORE.
  //
  // The layout used to return an "access denied" card instead of {children}.
  // That looked right and was not: Next renders the layout and the page
  // concurrently, so the page still executed, still called requireRole, and
  // still threw — filling the log with unhandled AuthErrors behind a page that
  // appeared to work.
  //
  // Each page now calls requireOperator(), which calls notFound(). This layout
  // only decides whether to draw the operator header, and app/admin/not-found.tsx
  // is what an unauthorised visitor actually sees.
  // Narrowed rather than asserted with `!`, so the header below can read
  // user.displayName without TypeScript taking our word for it.
  if (!user || !hasRole(user, "mod")) return <div className="min-h-dvh">{children}</div>;

  return (
    <div className="min-h-dvh">
      <header className="sticky top-0 z-40 border-b border-line bg-sand/90 backdrop-blur-xl">
        <div className="mx-auto flex h-14 max-w-[1500px] items-center gap-4 px-4">
          <span className="flex items-center gap-2 font-black">
            <Logo size={22} className="text-coral" />
            <span className="text-sm tracking-tight text-ink">BOARDWALK OPS</span>
          </span>

          <nav className="flex flex-1 items-center gap-1 overflow-x-auto">
            {NAV.map((item) => (
              <Link
                key={item.href}
                href={item.href}
                className="whitespace-nowrap rounded-lg px-3 py-1.5 text-sm font-bold text-ink-faint transition-colors hover:bg-mist hover:text-ink"
              >
                {item.label}
              </Link>
            ))}
          </nav>

          <span className="hidden text-xs font-bold text-ink-faint sm:inline">
            {user.displayName} · {user.role}
          </span>

          <form action={signOut}>
            <button
              type="submit"
              className="rounded-lg border border-line bg-mist px-3 py-1.5 text-xs font-bold text-ink-soft hover:text-ink"
            >
              Sign out
            </button>
          </form>
        </div>
      </header>

      <main className="mx-auto max-w-[1500px] px-4 py-6">{children}</main>
    </div>
  );
}
