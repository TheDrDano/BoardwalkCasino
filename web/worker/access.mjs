/**
 * Checks that Cloudflare Access let someone in. Only used when MANAGE_TEAM and MANAGE_AUD are set.
 *
 * Access protects an address, not a Worker. Without this check, someone could go around it on
 * any other address the Worker ever gets.
 */

const CLOCK_SKEW = 60;
const REFETCH_AFTER_MS = 60_000;
/** @type {{ team: string, keys: any[], at: number } | undefined} */
let cached;

/** @returns {Promise<boolean>} */
export async function accessAllows(request, team, aud) {
  const token = request.headers.get("cf-access-jwt-assertion");
  if (!token || !team || !aud) return false;
  try {
    const [head, body, signature, extra] = token.split(".");
    if (!signature || extra !== undefined) return false;

    const { alg, kid } = decode(head);
    if (alg !== "RS256" || !kid) return false;
    const jwk = await findKey(team, kid);
    if (!jwk) return false;

    const algorithm = { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" };
    const key = await crypto.subtle.importKey("jwk", jwk, algorithm, false, ["verify"]);
    const signed = new TextEncoder().encode(`${head}.${body}`);
    if (!(await crypto.subtle.verify(algorithm.name, key, bytes(signature), signed))) return false;

    const claims = decode(body);
    const now = Date.now() / 1000;
    return (
      claims.iss === issuer(team) &&
      [claims.aud].flat().includes(aud) &&
      typeof claims.exp === "number" &&
      claims.exp > now - CLOCK_SKEW &&
      !(claims.nbf > now + CLOCK_SKEW)
    );
  } catch (error) {
    console.error("Access check failed", String(error));
    return false;
  }
}

const issuer = (team) => `https://${team}.cloudflareaccess.com`;

async function findKey(team, kid) {
  const known = cached?.team === team ? cached.keys.find((key) => key.kid === kid) : undefined;
  // Access changes its keys now and then, so an unknown one means asking again. Not on every
  // bad token, though.
  if (known || (cached?.team === team && Date.now() - cached.at < REFETCH_AFTER_MS)) return known;
  const response = await fetch(`${issuer(team)}/cdn-cgi/access/certs`);
  if (!response.ok) throw new Error(`Access certs returned ${response.status}`);
  const { keys } = await response.json();
  cached = { team, keys, at: Date.now() };
  return keys.find((key) => key.kid === kid);
}

const bytes = (base64url) =>
  Uint8Array.from(atob(base64url.replaceAll("-", "+").replaceAll("_", "/")), (c) => c.charCodeAt(0));
const decode = (part) => JSON.parse(new TextDecoder().decode(bytes(part)));
