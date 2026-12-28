import { route } from "@/app/api/_lib";
import { env } from "@/lib/env";
import { requireUser } from "@/server/auth";
import { closeBrowser, myBrowserSession, openBrowser } from "@/server/browser";
import { savedBrowserOf } from "@/server/saved-browsers";

export const dynamic = "force-dynamic";

/** The rented browser. /api/browser is something else: only the browser containers call it. */
export const GET = route(async () => {
  const user = await requireUser();
  const [session, saved] = await Promise.all([myBrowserSession(), savedBrowserOf(user.id)]);
  return { origin: env.browserUrl, session, saved };
});
export const POST = route(async () => openBrowser());
export const DELETE = route(async () => closeBrowser());
