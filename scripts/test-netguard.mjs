import { strict as assert } from "node:assert";

import { ALLOWED_PORTS, checkTarget, isPublicAddress } from "../shared/netguard.mjs";

/**
 * The proxy browser's network guard.
 *
 * ============================================================================
 * A SECURITY TEST, NOT A FEATURE TEST. IT RUNS FIRST IN `npm test`.
 * ============================================================================
 *
 * `casino-browser` is a real Chromium with a real address bar on a host whose
 * LAN carries Proxmox, a game server and four products' databases. Two controls
 * keep it away from that LAN: the container has no route anywhere (a compose
 * property, checked by hand at deploy) and the proxy refuses private
 * destinations (this file, checked on every build).
 *
 * Each assertion below is a specific way that filter is normally broken. If one
 * fails, the fix is almost never to loosen the assertion.
 */

let checks = 0;
let failures = 0;

function check(name, run) {
  checks += 1;
  try {
    run();
    console.log(`  ok    ${name}`);
  } catch (error) {
    failures += 1;
    console.log(`  FAIL  ${name} — ${error.message}`);
  }
}

console.log("\nNetguard — addresses");

const PRIVATE_V4 = [
  ["0.0.0.0", "this network"],
  ["10.1.2.3", "RFC1918 /8"],
  ["127.0.0.1", "loopback"],
  ["169.254.169.254", "cloud metadata"],
  ["172.16.0.1", "RFC1918 /12 low"],
  ["172.27.0.1", "the Docker bridge this stack is on"],
  ["172.31.255.254", "RFC1918 /12 high"],
  ["192.168.1.1", "the router"],
  ["192.168.1.50", "where Proxmox lives"],
  ["192.0.2.1", "TEST-NET"],
  ["100.64.0.1", "CGNAT"],
  ["198.18.0.1", "benchmarking"],
  ["224.0.0.1", "multicast"],
  ["255.255.255.255", "broadcast"],
];

for (const [address, why] of PRIVATE_V4) {
  check(`v4 ${address} refused (${why})`, () => {
    assert.equal(isPublicAddress(address, 4), false);
  });
}

check("public v4 is allowed", () => {
  assert.equal(isPublicAddress("1.1.1.1", 4), true);
  assert.equal(isPublicAddress("8.8.8.8", 4), true);
});

check("172.15 and 172.32 are NOT RFC1918 and stay allowed", () => {
  // The /12 is 172.16-172.31. Getting the boundary wrong the other way
  // silently blocks legitimate hosts.
  assert.equal(isPublicAddress("172.15.0.1", 4), true);
  assert.equal(isPublicAddress("172.32.0.1", 4), true);
});

check("v6 loopback, link-local, ULA and multicast refused", () => {
  for (const address of ["::", "::1", "fe80::1", "fd00::1", "fc00::1", "ff02::1"]) {
    assert.equal(isPublicAddress(address, 6), false, address);
  }
});

check("IPv4-mapped IPv6 is unwrapped, not waved through", () => {
  assert.equal(isPublicAddress("::ffff:192.168.1.1", 6), false);
  assert.equal(isPublicAddress("::ffff:127.0.0.1", 6), false);
  assert.equal(isPublicAddress("::ffff:1.1.1.1", 6), true);
});

check("public v6 is allowed", () => {
  assert.equal(isPublicAddress("2606:4700:4700::1111", 6), true);
});

check("unknown family and malformed input are refused", () => {
  assert.equal(isPublicAddress("1.1.1.1", 0), false);
  assert.equal(isPublicAddress("1.2.3", 4), false);
  assert.equal(isPublicAddress("999.1.1.1", 4), false);
  assert.equal(isPublicAddress("", 4), false);
});

console.log("\nNetguard — ports");

check("only 80 and 443 are proxyable", () => {
  assert.deepEqual([...ALLOWED_PORTS].sort((a, b) => a - b), [80, 443]);
});

check("ports that turn a proxy into something else are refused", () => {
  // 22 makes it an SSH client, 25 an open mail relay, 5432 a database client,
  // 8006 the Proxmox web UI, 6379 Redis.
  for (const port of [22, 23, 25, 445, 3389, 5432, 6379, 8006, 9000]) {
    assert.notEqual(checkTarget("example.com", port), null, `port ${port}`);
  }
});

check("browsing ports are allowed", () => {
  assert.equal(checkTarget("example.com", 80), null);
  assert.equal(checkTarget("example.com", 443), null);
});

console.log("\nNetguard — names");

check("loopback and local-ish names are refused", () => {
  for (const name of ["localhost", "foo.localhost", "printer.local", "svc.internal"]) {
    assert.notEqual(checkTarget(name, 80), null, name);
  }
});

check("docker's host escape hatches are refused", () => {
  assert.notEqual(checkTarget("host.docker.internal", 80), null);
  assert.notEqual(checkTarget("gateway.docker.internal", 80), null);
});

check("this estate's own container names are refused", () => {
  // A browser that can reach casino-db does not need the LAN to do damage.
  for (const name of ["casino-db", "casino-www", "casino-realtime", "otm-caddy-1", "otm-db-1"]) {
    assert.notEqual(checkTarget(name, 80), null, name);
  }
});

check("a bare private IP typed into the address bar is refused", () => {
  // This one skips DNS entirely, so it has to be caught by name-checking too.
  for (const ip of ["192.168.1.1", "10.0.0.1", "172.20.0.5", "127.0.0.1", "169.254.169.254"]) {
    assert.notEqual(checkTarget(ip, 80), null, ip);
    assert.notEqual(checkTarget(ip, 443), null, ip);
  }
});

check("a bare public IP is allowed", () => {
  assert.equal(checkTarget("1.1.1.1", 443), null);
});

check("ordinary hosts are allowed", () => {
  for (const name of ["example.com", "en.wikipedia.org", "news.bbc.co.uk"]) {
    assert.equal(checkTarget(name, 443), null, name);
  }
});

check("empty and whitespace hosts are refused", () => {
  assert.notEqual(checkTarget("", 80), null);
  assert.notEqual(checkTarget("   ", 80), null);
  assert.notEqual(checkTarget(undefined, 80), null);
});

console.log(
  failures === 0
    ? `\nPASS: ${checks}/${checks} netguard checks hold`
    : `\nFAIL: ${failures}/${checks}`,
);
process.exit(failures === 0 ? 0 : 1);
