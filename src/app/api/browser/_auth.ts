/**
 * The shared secret between the router and this app.
 *
 * The router runs in the container with internet egress and holds no database
 * connection, so every read and write it needs goes through these routes. They
 * are 404'd at the edge on both public hostnames AND check this token, so the
 * edge rule and the app check fail independently.
 */
const TOKEN = process.env.CASINO_BROWSER_TOKEN ?? "";

export function routerAuthorised(request: Request): boolean {
  // An unset token means "refuse everything" rather than "allow everything" —
  // the failure mode of a missing environment variable must not be an open
  // endpoint that hands out browser sessions.
  if (!TOKEN) return false;
  return request.headers.get("x-browser-token") === TOKEN;
}
