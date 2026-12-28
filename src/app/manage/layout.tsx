import type { Metadata } from "next";

import { PanelNav } from "@/components/admin/nav";
import { Logo } from "@/components/icons";
import { ThemeButton } from "@/components/theme-button";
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
    <div className="mx-auto min-h-dvh max-w-[1700px] lg:grid lg:grid-cols-[232px_minmax(0,1fr)]">
      <header className="sticky top-0 z-40 flex flex-col gap-3 border-line bg-sand/92 px-4 pt-3 backdrop-blur-xl max-lg:border-b-2 lg:h-dvh lg:border-r-2 lg:py-5">
        <div className="flex items-center justify-between gap-3">
          <span className="flex items-center gap-2 whitespace-nowrap font-black text-ink">
            <Logo size={26} className="text-coral" />
            Boardwalk Ops
          </span>
          <ThemeButton />
        </div>
        <PanelNav admin={hasRole(user, "admin")} />
        <div className="mt-auto flex items-center justify-between gap-3 max-lg:absolute max-lg:right-16 max-lg:top-3 lg:rounded-xl lg:border-2 lg:border-line lg:bg-paper lg:p-3">
          <span className="min-w-0 truncate text-sm text-ink-soft max-sm:hidden">
            <strong className="text-ink lg:block">{user.displayName}</strong> {user.role}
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

      <div className="min-w-0">
        <main className="px-4 py-6 lg:px-8">{children}</main>
        {credit}
      </div>
    </div>
  );
}
