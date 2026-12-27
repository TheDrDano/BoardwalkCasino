import type { Metadata } from "next";

import { PanelNav } from "@/components/admin/nav";
import { Logo } from "@/components/icons";
import { currentUser, hasRole } from "@/server/auth";
import { operatorSignOut } from "@/server/operator-session";
import { MAKER } from "@shared/maker.mjs";

export const metadata: Metadata = {
  title: { default: "Overview", template: "%s · Boardwalk Ops" },
};
export const dynamic = "force-dynamic";

/** Only the frame. Who gets in is decided by requireOperator() on each page. */
export default async function AdminLayout({ children }: { children: React.ReactNode }) {
  const user = await currentUser();
  const credit = (
    <footer className="px-4 py-6 text-center text-xs text-ink-faint">
      A{" "}
      <a href={MAKER.url} target="_blank" rel="noopener" className="font-bold underline hover:text-ink">
        {MAKER.name}
      </a>{" "}
      project
    </footer>
  );
  if (!user || !hasRole(user, "mod")) {
    return (
      <>
        {children}
        {credit}
      </>
    );
  }

  return (
    <div className="min-h-dvh">
      <header className="sticky top-0 z-40 border-b-2 border-line bg-sand/90 backdrop-blur-xl">
        <div className="mx-auto flex max-w-7xl flex-wrap items-center gap-x-4 px-4 py-2 md:flex-nowrap">
          <span className="flex items-center gap-2 text-sm font-black text-ink">
            <Logo size={22} className="text-coral" />
            Boardwalk Ops
          </span>

          <div className="order-last flex w-full min-w-0 md:order-none md:w-auto md:flex-1">
            <PanelNav admin={hasRole(user, "admin")} />
          </div>

          <span className="ml-auto whitespace-nowrap text-xs text-ink-soft">
            <strong className="text-ink">{user.displayName}</strong>, {user.role}
          </span>
          <form action={operatorSignOut}>
            <button
              type="submit"
              className="whitespace-nowrap rounded-lg border-2 border-line bg-paper px-3 py-1.5 text-xs font-bold text-ink hover:border-line-strong"
            >
              Sign out
            </button>
          </form>
        </div>
      </header>

      <main className="mx-auto max-w-7xl px-4 py-6">{children}</main>
      {credit}
    </div>
  );
}
