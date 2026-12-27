import { strict as assert } from "node:assert";

/**
 * The email pattern.
 *
 * ============================================================================
 * THIS TEST EXISTS BECAUSE THE PATTERN SHIPPED BROKEN AND NOBODY COULD TELL.
 * ============================================================================
 *
 * The sign-up copy lost its backslashes on the way into the file, so `\s`
 * became a literal `s` and the pattern read `[^@s]+@[^@s.]+.[^@s]+`. That
 * rejects every address with the letter S in the local part or the first domain
 * label: `bob@gmail.com` worked, `sam@gmail.com` did not.
 *
 * A bug like that is invisible from the inside. Nobody reports "the letter S is
 * broken" — they report that they cannot sign up, and only some of them do. It
 * was found when a real school domain, `@stu.bps-ok.org`, could not register.
 *
 * So the pattern is asserted against addresses that must work, including the
 * shapes that broke: multi-label domains, hyphens, dotted local parts, and
 * plenty of the letter S.
 *
 * It is read from the source rather than imported, because src/server/auth.ts
 * is `server-only` TypeScript and this harness is plain Node. Reading it is
 * also the point: it verifies the regex AS WRITTEN IN THE FILE, which is
 * exactly where the escaping was lost.
 */

import { readFileSync } from "node:fs";

const source = readFileSync(new URL("../src/server/auth.ts", import.meta.url), "utf8");

const match = source.match(/export const EMAIL_PATTERN = (\/.+\/);/);
if (!match) {
  console.error("FAIL: EMAIL_PATTERN not found in src/server/auth.ts");
  process.exit(1);
}

const body = match[1].slice(1, match[1].lastIndexOf("/"));
const EMAIL = new RegExp(body);

let checks = 0;
let failures = 0;

function accepts(address, why) {
  checks += 1;
  const ok = EMAIL.test(address);
  if (!ok) failures += 1;
  console.log(`  ${ok ? "ok  " : "FAIL"}  accepts  ${address.padEnd(34)} ${why}`);
}

function rejects(address, why) {
  checks += 1;
  const ok = !EMAIL.test(address);
  if (!ok) failures += 1;
  console.log(`  ${ok ? "ok  " : "FAIL"}  rejects  ${address.padEnd(34) || "(empty)"} ${why}`);
}

console.log(`\nEmail pattern — ${match[1]}`);
console.log("\nMust be accepted");

// The address that found the bug, and its shape.
accepts("daniel@stu.bps-ok.org", "the real school domain");
accepts("first.last@stu.bps-ok.org", "dotted local part on a sub-domain");
accepts("s@stu.bps-ok.org", "S everywhere, which the broken one refused");

accepts("sam@gmail.com", "an S in the local part");
accepts("bob@gmail.com", "no S, which was the only kind that worked");
accepts("someone@example.co.uk", "two-label public suffix");
accepts("a.b.c@deep.sub.domain.example.org", "several labels");
accepts("user+tag@gmail.com", "plus addressing");
accepts("user_name@my-domain.com", "underscore and hyphen");
accepts("UPPER@Example.COM", "case is normalised elsewhere, not rejected here");
accepts("x@y.zz", "the shortest realistic address");
accepts("hello@xn--bcher-kva.example", "punycode domain");

console.log("\nMust be rejected");

rejects("", "empty");
rejects("nobody", "no domain at all");
rejects("nobody@", "nothing after the @");
rejects("@example.com", "nothing before the @");
rejects("no spaces@example.com", "a space in the local part");
rejects("nobody@exam ple.com", "a space in the domain");
rejects("nobody@localhost", "no dot, so not a routable domain");
rejects("two@at@example.com", "two @ signs");
rejects("nobody@example..com", "an empty label");
rejects("nobody@.example.com", "a leading dot");
rejects("nobody@example.com.", "a trailing dot");

console.log(
  failures === 0
    ? `\nPASS: ${checks}/${checks} email checks hold`
    : `\nFAIL: ${failures}/${checks}`,
);
process.exit(failures === 0 ? 0 : 1);
