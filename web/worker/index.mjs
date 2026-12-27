/**
 * The public site's Worker.
 *
 * Pages, styles and scripts are plain files, and Cloudflare serves those without starting this.
 * It only runs for /api and /ws, and hands them to the home server through OSapi, with the key
 * the browser must never see.
 */

const SAFE_METHODS = new Set(["GET", "HEAD", "OPTIONS"]);

export default {
  /**
   * @param {Request} request
   * @param {{ GATEWAY_URL?: string, OSAPI_KEY?: string }} env
   */
  async fetch(request, env) {
    const url = new URL(request.url);
    if (!env.GATEWAY_URL || !env.OSAPI_KEY) {
      console.error("GATEWAY_URL or OSAPI_KEY is not set");
      return refuse(500, "gateway_misconfigured");
    }

    // /ws only exists as a live connection, and /api never is one.
    const live = request.headers.get("upgrade")?.toLowerCase() === "websocket";
    if (live !== (url.pathname === "/ws")) return refuse(404, "Not found.");

    // Only this site may use the player's session. Browsers send Origin with every change and
    // every WebSocket. The check has to be here: OSapi and the home server only see the Worker.
    if ((live || !SAFE_METHODS.has(request.method)) && request.headers.get("origin") !== url.origin) {
      return refuse(403, "Wrong origin.");
    }

    const headers = new Headers(request.headers);
    // Checked above. OSapi would compare it with its own list of domains and refuse it.
    headers.delete("origin");
    headers.delete("referer");
    headers.set("X-OSapi-Key", env.OSAPI_KEY);
    // Cloudflare replaces the visitor's address between two domains, so it goes along by hand.
    headers.set("X-Casino-Client-IP", request.headers.get("cf-connecting-ip") ?? "unknown");

    try {
      return await fetch(env.GATEWAY_URL.replace(/\/+$/, "") + url.pathname + url.search, {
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
  },
};

/** The same shape the home server uses, so the site shows it like any other message. */
function refuse(status, error) {
  return Response.json({ error }, { status, headers: { "Cache-Control": "no-store" } });
}
