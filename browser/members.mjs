import { Resolver } from "node:dns/promises";

/**
 * Finds the browsers that are running, however many there are.
 *
 * Docker's own DNS knows them: the service's name gives every container's address, and each
 * address gives a container's name. So the number is only in one place, `CASINO_BROWSERS`, and
 * a browser that was added a moment ago takes part without anything being restarted.
 *
 * This also only works on Docker's network. Nobody outside can put a browser on the list.
 */
const SERVICE = process.env.BROWSER_SERVICE ?? "casino-browser";

// Not the resolver that everything else uses: a short wait here must not slow down browsing.
const dns = new Resolver({ timeout: 2_000, tries: 2 });

/** @returns {Promise<Map<string, string>>} address -> container name */
export async function findMembers() {
  let addresses;
  try {
    addresses = await dns.resolve4(SERVICE);
  } catch (error) {
    // No browsers at all is normal: they're optional.
    if (error.code === "ENOTFOUND" || error.code === "ENODATA") return new Map();
    throw error;
  }

  const found = await Promise.all(
    addresses.map(async (address) => {
      try {
        // "boardwalkcasino-casino-browser-7.casino-browser-net"
        const [name] = await dns.reverse(address);
        return [address, name.split(".")[0]];
      } catch {
        return null; // Stopped just now.
      }
    }),
  );
  return new Map(found.filter(Boolean));
}
