import Link from "next/link";

import { Logo } from "@/components/icons";
import { currentUser } from "@/server/auth";

export const dynamic = "force-dynamic";

/**
 * What an unauthorised visitor to the operator panel sees.
 *
 * Reached by `requireOperator()` calling `notFound()`, which every admin page
 * does. A signed-out visitor and an under-privileged one land here identically:
 * nothing on this page confirms that an operator panel exists at this address.
 *
 * The one concession is the sign-in hint below, and it is here because the
 * alternative cost a real afternoon — see the comment on it.
 */
export default async function AdminNotFound() {
  const user = await currentUser();

  return (
    <div className="flex min-h-dvh items-center justify-center px-4">
      <div className="panel max-w-sm p-8 text-center">
        <Logo size={30} className="mx-auto mb-3 text-line-strong" />

        <p className="text-sm font-bold text-ink-soft">Nothing here.</p>

        {user ? (
          <p className="mt-3 text-[11px] leading-relaxed text-ink-faint">
            Signed in as {user.displayName}, which is not an operator account.
          </p>
        ) : (
          <>
            <Link
              href="/login"
              className="mt-4 inline-block rounded-xl border-2 border-line bg-paper px-4 py-2 text-xs font-bold text-ink transition-colors hover:border-line-strong"
            >
              Sign in
            </Link>

            {/*
              THE SESSION COOKIE IS HOST-SCOPED, AND IT TRIPS EVERYONE UP.

              It is set with no `domain` attribute, so a session created on
              casino.otmstudio.xyz is never sent to m-casino.otmstudio.xyz. An
              operator signs in on the casino, opens the panel, gets this page,
              and reasonably concludes the panel is broken.

              Scoping the cookie to `.otmstudio.xyz` would remove the confusion
              and is the wrong trade — it would hand the operator session to
              every hostname in the estate, including ones this product does not
              own. One sentence of explanation is cheaper than that.
            */}
            <p className="mt-3 text-[11px] leading-relaxed text-ink-faint">
              Sign in <strong className="text-ink-soft">on this hostname</strong>. A session from
              the casino does not carry over — the cookie is scoped per host on purpose.
            </p>
          </>
        )}
      </div>
    </div>
  );
}
