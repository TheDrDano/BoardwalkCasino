import { accessAllows } from "./access.mjs";

/**
 * The public site's Worker.
 *
 * Pages, styles and scripts are plain files, and Cloudflare serves those without starting this.
 * It only runs for /api, /ws and /manage, and hands them to the home server through OSapi, with
 * the key the browser must never see.
 */

const SAFE_METHODS = new Set(["GET", "HEAD", "OPTIONS"]);

const PANEL_HEADERS = {
  "X-Frame-Options": "DENY",
  "X-Content-Type-Options": "nosniff",
  "Referrer-Policy": "same-origin",
  "X-Robots-Tag": "noindex, nofollow",
  "Content-Security-Policy":
    "default-src 'self'; script-src 'self' 'unsafe-inline'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; frame-ancestors 'none'; base-uri 'self'; form-action 'self'; object-src 'none'",
};

export default {
  /**
   * @param {Request} request
   * @param {{ GATEWAY_URL?: string, OSAPI_KEY?: string, MANAGE_TEAM?: string, MANAGE_AUD?: string }} env
   */
  async fetch(request, env) {
    const url = new URL(request.url);
    if (!env.GATEWAY_URL || !env.OSAPI_KEY) {
      console.error("GATEWAY_URL or OSAPI_KEY is not set");
      return refuse(500, "gateway_misconfigured");
    }

    // /ws only exists as a live connection, and nothing else is one.
    const live = request.headers.get("upgrade")?.toLowerCase() === "websocket";
    if (live !== (url.pathname === "/ws")) return refuse(404, "Not found.");

    // Only this site may use the player's session. Browsers send Origin with every change and
    // every WebSocket. The check has to be here: OSapi and the home server only see the Worker.
    if ((live || !SAFE_METHODS.has(request.method)) && request.headers.get("origin") !== url.origin) {
      return refuse(403, "Wrong origin.");
    }

    const panel = url.pathname === "/manage" || url.pathname.startsWith("/manage/");
    // The panel has its own sign-in. A login from Cloudflare Access in front of it is a choice,
    // and once either setting is there, nobody gets past without one.
    const locked = Boolean(env.MANAGE_TEAM || env.MANAGE_AUD);
    if (panel && locked && !(await accessAllows(request, env.MANAGE_TEAM, env.MANAGE_AUD))) {
      return new Response(
        "Cloudflare Access has to let you in first. See \"A second lock on the panel\" in README.md.\n",
        { status: 403, headers: { "Cache-Control": "no-store" } },
      );
    }

    const headers = new Headers(request.headers);
    // Checked above. OSapi would compare it with its own list of domains and refuse it.
    headers.delete("origin");
    headers.delete("referer");
    headers.set("X-OSapi-Key", env.OSAPI_KEY);
    // Cloudflare replaces the visitor's address between two domains, so it goes along by hand.
    headers.set("X-Casino-Client-IP", request.headers.get("cf-connecting-ip") ?? "unknown");

    const gateway = new URL(env.GATEWAY_URL);
    let response;
    try {
      response = await fetch(gateway.href.replace(/\/+$/, "") + url.pathname + url.search, {
        method: request.method,
        headers,
        body: request.body,
        // Google sign-in answers with redirects, and those are for the browser to follow.
        redirect: "manual",
      });
    } catch (error) {
      console.error("OSapi unreachable", String(error));
      return refuse(503, "home_offline");
    }
    if (!panel) return response;

    // A copy, because the headers of an answer from fetch() can't be changed.
    response = new Response(response.body, response);
    for (const [name, value] of Object.entries(PANEL_HEADERS)) response.headers.set(name, value);
    // The panel redirects to its own pages, and OSapi turns those into addresses of its own.
    const location = response.headers.get("location");
    if (location && URL.canParse(location, gateway)) {
      const to = new URL(location, gateway);
      if (to.origin === gateway.origin) response.headers.set("location", to.pathname + to.search);
    }
    return response;
  },
};

/** The same shape the home server uses, so the site shows it like any other message. */
function refuse(status, error) {
  return Response.json({ error }, { status, headers: { "Cache-Control": "no-store" } });
}
