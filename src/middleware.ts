import { NextResponse, type NextRequest } from "next/server";

/**
 * Host-based surface routing.
 *
 * One image serves two hostnames:
 *
 *   casino.otmstudio.xyz     the casino. /admin* does not exist here.
 *   m-casino.otmstudio.xyz   the operator panel. Only /admin* exists.
 *
 * ============================================================================
 * ONE LABEL, HYPHENATED. `m-casino`, NEVER `manage.casino`.
 * ============================================================================
 *
 * Cloudflare's universal certificate covers exactly one label under the apex.
 * A two-label name fails TLS on its very first request, with an error the
 * browser reports as its own problem rather than as a certificate one. The
 * estate's one-label rule is in Docs/ARCHITECTURE.md, and `manage-charter` and
 * `m-dash.eclipsehosts.xyz` are the existing worked examples.
 *
 * `manage.otmstudio.xyz` was not an option regardless — it is OTM's own control
 * plane and has been since before this product existed. Two Caddy site blocks
 * for one hostname is a config that fails to parse, and Caddy then keeps
 * serving the PREVIOUS config, so the symptom would have been "the casino is
 * unreachable" with nothing in its own logs.
 *
 * ============================================================================
 * THIS IS NOT THE SECURITY BOUNDARY.
 * ============================================================================
 *
 * Middleware decides which surface a hostname SHOWS. `requireRole()` in
 * src/server/auth.ts decides who may read across accounts, server-side, on
 * every admin page and every admin action. The split is enforced a third time
 * in the Caddyfile, so one control travels with the app and one with the
 * deployment and they fail independently.
 */

const MANAGE_HOST = (process.env.CASINO_MANAGE_HOST ?? "m-casino.otmstudio.xyz").toLowerCase();

/** Paths the operator panel needs even though they are not /admin. */
const MANAGE_ALLOWED = ["/admin", "/login", "/logout", "/api/health", "/api/admin"];

function hostOf(request: NextRequest): string {
  // Behind Cloudflare and Caddy the original host arrives in X-Forwarded-Host;
  // `request.nextUrl.host` is the internal container address.
  const forwarded = request.headers.get("x-forwarded-host") ?? request.headers.get("host") ?? "";
  return forwarded.split(",")[0]?.trim().split(":")[0]?.toLowerCase() ?? "";
}

export function middleware(request: NextRequest) {
  const host = hostOf(request);
  const { pathname } = request.nextUrl;

  if (host === MANAGE_HOST) {
    // The panel's front door is /admin, not the casino lobby.
    if (pathname === "/") {
      return NextResponse.rewrite(new URL("/admin", request.url));
    }

    const allowed = MANAGE_ALLOWED.some(
      (prefix) => pathname === prefix || pathname.startsWith(`${prefix}/`),
    );

    // THE CASINO ITSELF DOES NOT EXIST ON THIS HOSTNAME. Not the games, not the
    // lobby, not the WebSocket. An operator panel that also happens to serve a
    // playable casino is a panel whose Cloudflare Access policy is protecting
    // the wrong thing.
    if (!allowed) {
      return NextResponse.rewrite(new URL("/admin/not-here", request.url));
    }

    const response = NextResponse.next();
    // Belt and braces with the Caddyfile: this must never be cached anywhere
    // between here and the operator's browser.
    response.headers.set("Cache-Control", "no-store, private");
    response.headers.set("X-Robots-Tag", "noindex, nofollow");
    return response;
  }

  // On every public hostname the operator panel does not exist.
  if (pathname === "/admin" || pathname.startsWith("/admin/") || pathname.startsWith("/api/admin")) {
    return NextResponse.rewrite(new URL("/admin/not-here", request.url));
  }

  return NextResponse.next();
}

export const config = {
  // Skip Next's own assets. Matching them would add a middleware invocation to
  // every chunk request for no decision.
  matcher: ["/((?!_next/static|_next/image|favicon.ico|.*\\.(?:svg|png|jpg|jpeg|gif|webp|ico)$).*)"],
};
