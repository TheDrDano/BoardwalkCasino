import { NextResponse, type NextRequest } from "next/server";

/**
 * Which address shows what.
 *
 * One server answers two: the API that the public site calls through OSapi, and the operator
 * panel on its own hostname. This only decides what a hostname shows. Who may use the panel is
 * checked by requireOperator() on every page and requireRole() in every action.
 *
 * The panel's name has to be one label (`m-casino`, not `manage.casino`): Cloudflare's free
 * certificate covers one label under the domain and no more.
 */
const MANAGE_HOST = (process.env.CASINO_MANAGE_HOST ?? "m-casino.otmstudio.xyz").toLowerCase();

const PANEL_PATHS = ["/admin", "/login", "/api/health", "/api/avatars"];

const under = (path: string, prefix: string) => path === prefix || path.startsWith(`${prefix}/`);

export function middleware(request: NextRequest) {
  const { pathname } = request.nextUrl;
  // Caddy and OSapi both pass the address the visitor typed in X-Forwarded-Host.
  const forwarded = request.headers.get("x-forwarded-host") ?? request.headers.get("host") ?? "";
  const host = forwarded.split(",")[0].trim().split(":")[0].toLowerCase();

  if (host !== MANAGE_HOST) {
    return under(pathname, "/api") ? NextResponse.next() : nothingHere();
  }

  if (pathname === "/") return NextResponse.rewrite(new URL("/admin", request.url));
  if (!PANEL_PATHS.some((prefix) => under(pathname, prefix))) return nothingHere();

  const response = NextResponse.next();
  if (!under(pathname, "/api/avatars")) {
    response.headers.set("Cache-Control", "no-store, private");
  }
  return response;
}

/** Says nothing about which addresses do exist. */
function nothingHere() {
  return new NextResponse("Nothing here.\n", { status: 404 });
}

export const config = {
  matcher: ["/((?!_next/static|icon.svg).*)"],
};
