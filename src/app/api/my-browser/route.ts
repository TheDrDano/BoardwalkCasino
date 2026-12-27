import { route } from "@/app/api/_lib";
import { env } from "@/lib/env";
import { closeBrowser, myBrowserSession, openBrowser } from "@/server/browser";

export const dynamic = "force-dynamic";

/** The rented browser. /api/browser is something else: only the browser containers call it. */
export const GET = route(async () => ({ origin: env.browserUrl, session: await myBrowserSession() }));
export const POST = route(async () => openBrowser());
export const DELETE = route(async () => closeBrowser());
