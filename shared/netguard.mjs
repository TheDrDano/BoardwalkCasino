/**
 * Which addresses the browser's proxy will connect to.
 *
 * ============================================================================
 * THIS IS THE ONLY THING STOPPING THE BROWSER REACHING THE LAN.
 * ============================================================================
 *
 * The proxy browser is a real Chromium with a real address bar, driven by a
 * person. That means the destination is chosen by a human at runtime, so there
 * is no allowlist to check it against and no template to build it from — the
 * defence has to be about WHERE a connection may go, not what was typed.
 *
 * The host this runs on shares a LAN with Proxmox, a game server and four
 * products' databases. Without this filter, typing `http://192.168.1.1` into
 * that browser reaches the router's admin page, and `http://192.168.1.x:8006`
 * reaches Proxmox. That is not a hypothetical: it is the first thing anyone
 * tries in a browser that lives inside somebody else's network.
 *
 * There are two independent controls, and this is the second one:
 *
 *   1. The Chromium container has NO ROUTE ANYWHERE. It sits alone on an
 *      `internal: true` Docker network, so it cannot open a socket to the LAN,
 *      the internet, or the casino database even if it wanted to. Every packet
 *      it sends goes to the proxy, because there is nowhere else for it to go.
 *   2. The proxy refuses to connect anywhere private. That is this file.
 *
 * Control 1 is the strong one. Control 2 exists because control 1 is a property
 * of a compose file that somebody will one day edit, and because the proxy
 * itself is on a network that does reach the LAN.
 *
 * DO NOT relax this to "allow one private host". A browser is a confused
 * deputy: any page it loads can make requests, so an exception for one internal
 * address is an exception any website can use.
 */

/**
 * Is this a routable public-internet address?
 *
 * @param {string} address
 * @param {number} family 4 or 6
 */
export function isPublicAddress(address, family) {
  if (family === 4) {
    const parts = String(address).split(".").map(Number);
    if (
      parts.length !== 4 ||
      parts.some((part) => !Number.isInteger(part) || part < 0 || part > 255)
    ) {
      return false;
    }

    const [a, b] = parts;

    if (a === 0) return false; // this network
    if (a === 10) return false; // RFC1918
    if (a === 127) return false; // loopback
    if (a === 169 && b === 254) return false; // link-local, and cloud metadata
    if (a === 172 && b >= 16 && b <= 31) return false; // RFC1918, and Docker's bridges
    if (a === 192 && b === 168) return false; // RFC1918
    if (a === 100 && b >= 64 && b <= 127) return false; // CGNAT
    if (a === 192 && b === 0) return false; // IETF assignments / TEST-NET
    if (a === 198 && (b === 18 || b === 19)) return false; // benchmarking
    if (a >= 224) return false; // multicast and everything reserved above it

    return true;
  }

  if (family === 6) {
    const lower = String(address).toLowerCase();

    if (lower === "::" || lower === "::1") return false;
    if (lower.startsWith("fe80")) return false; // link-local
    if (lower.startsWith("fc") || lower.startsWith("fd")) return false; // unique local
    if (lower.startsWith("ff")) return false; // multicast

    // ::ffff:192.168.1.1 is a v4 address wearing a v6 hat. Skipping this is a
    // well-travelled way to smuggle a private address past a v4-only filter.
    const mapped = lower.match(/^::ffff:(\d+\.\d+\.\d+\.\d+)$/);
    if (mapped) return isPublicAddress(mapped[1], 4);
    if (lower.startsWith("::ffff:")) return false;

    return true;
  }

  return false;
}

/**
 * Ports the proxy will open a tunnel to.
 *
 * ============================================================================
 * A CONNECT PROXY THAT ALLOWS ANY PORT IS A PORT SCANNER.
 * ============================================================================
 *
 * `CONNECT host:22` through an unrestricted proxy is an SSH client; `CONNECT
 * host:25` is an open mail relay, which is how a residential IP gets onto a
 * blocklist within hours. Browsing needs two ports, so it gets two.
 *
 * Chromium itself refuses most of these via its own restricted-port list, but
 * that list lives in the container a user is driving and is not a control we
 * own.
 */
export const ALLOWED_PORTS = new Set([80, 443]);

/** Schemes the proxy will forward. Anything else is refused outright. */
export const ALLOWED_SCHEMES = new Set(["http:", "https:"]);

/**
 * Hostnames refused before DNS is even attempted.
 *
 * The address filter above catches these once resolved, but refusing by name
 * gives a clearer log line and avoids handing an internal name to a resolver
 * that might be somebody else's.
 */
const REFUSED_NAMES = [
  /^localhost$/i,
  /\.localhost$/i,
  /\.local$/i,
  /\.internal$/i,
  /^host\.docker\.internal$/i,
  /^gateway\.docker\.internal$/i,
  // Every container name in this estate. A browser that can reach
  // `casino-db:5432` does not need the LAN to do damage.
  /^casino-/i,
  /^otm-/i,
];

/**
 * @returns {string|null} a refusal reason, or null if the target is acceptable
 *   so far. The address check still has to pass at connect time.
 */
export function checkTarget(hostname, port) {
  const name = String(hostname ?? "").trim().toLowerCase();

  if (!name) return "no host";

  // The watchdog's own pseudo-host. It resolves nowhere and the proxy answers
  // it directly, so it never reaches a socket - but saying so here means the
  // exemption is visible next to the rules rather than implied by call order.
  if (name === "search.boardwalk" || name === "reset.boardwalk") return null;
  if (!ALLOWED_PORTS.has(Number(port))) return `port ${port} not allowed`;
  if (REFUSED_NAMES.some((pattern) => pattern.test(name))) return "internal name";

  // A bare IP in the address bar skips DNS entirely, so check it here too.
  if (/^\d+\.\d+\.\d+\.\d+$/.test(name) && !isPublicAddress(name, 4)) {
    return "private address";
  }
  if (name.includes(":") && !isPublicAddress(name.replace(/^\[|\]$/g, ""), 6)) {
    return "private address";
  }

  return null;
}
