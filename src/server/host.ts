import "server-only";

import { headers } from "next/headers";

/**
 * Which surface is this request on?
 *
 * ============================================================================
 * ONE IMAGE, TWO HOSTNAMES — AND THE LAYOUT HAS TO KNOW WHICH.
 * ============================================================================
 *
 * `src/middleware.ts` already routes by host, but middleware can only rewrite a
 * path; it cannot tell a React layout what to render. Without this the root
 * layout has no idea it is on the operator panel, so it wraps every page in the
 * casino's chrome — a wordmark, a token balance, a chat button and a nav bar
 * whose every link 404s on that hostname.
 *
 * That is exactly what shipped: `m-casino.otmstudio.xyz/login` rendered the
 * lobby header. The panel looked broken because it was.
 *
 * `SiteChrome` skips the chrome for `/admin*` by pathname, which covers the
 * panel's own pages but NOT the sign-in page an operator has to pass through
 * first. Host is the correct discriminator; path was a stand-in for it.
 */
export async function isManageHost(): Promise<boolean> {
  const headerList = await headers();

  // Behind Cloudflare and Caddy the original host arrives in X-Forwarded-Host;
  // `host` is the internal container address.
  const raw = headerList.get("x-forwarded-host") ?? headerList.get("host") ?? "";
  const host = raw.split(",")[0]?.trim().split(":")[0]?.toLowerCase() ?? "";

  const manage = (process.env.CASINO_MANAGE_HOST ?? "m-casino.otmstudio.xyz").toLowerCase();

  return host === manage;
}
