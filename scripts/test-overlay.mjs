import { strict as assert } from "node:assert";

import { OVERLAY, OVERLAY_SCRIPT, withOverlay } from "../browser/overlay.mjs";

/**
 * The session overlay.
 *
 * ============================================================================
 * THIS TEST EXISTS BECAUSE THE OVERLAY SHIPPED WITH A SYNTAX ERROR.
 * ============================================================================
 *
 * The script was a template literal inside router.mjs, edited through patch
 * scripts. A regex in it — `pathname.replace(/\/+$/, "")` — arrived at the
 * browser as `/\\/+$/`, which is not a valid regex literal. The whole script
 * failed to parse, so nothing ran at all: no cost display, no idle warning and
 * no activity beacon. Because the beacon never fired, every session also idled
 * out after five minutes no matter how much it was being used.
 *
 * It presented as a styling complaint. It was a parse failure, and no amount of
 * looking at the page would have shown it — the markup was all there, inert.
 *
 * So: parse the script the way a browser would, and assert the properties that
 * silently broke. A `new Function` here is the same parser the page uses.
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

console.log("\nOverlay");

check("the injected script parses", () => {
  // The exact failure that shipped: this throws on a bad regex literal.
  new Function(OVERLAY_SCRIPT);
});

check("the script contains no backslashes at all", () => {
  // Every escaping bug this file has had came from one. Rather than trying to
  // validate escapes through however many layers, there simply are none — so
  // the check is a character search, which cannot itself be got wrong.
  const at = OVERLAY_SCRIPT.indexOf("\\");
  assert.equal(
    at,
    -1,
    at === -1 ? "" : `backslash at ${at}: ${JSON.stringify(OVERLAY_SCRIPT.slice(at - 40, at + 40))}`,
  );
});

check("it trims trailing slashes without a regex", () => {
  // The beacon URL is built from location.pathname. A trailing slash produces
  // `/u/x/y//_active`, which the router does not route — so the activity ping
  // silently 404s and the session idles out on a player who is right there.
  assert.ok(OVERLAY_SCRIPT.includes('charAt(base.length - 1) === "/"'), "no trim loop found");
  assert.ok(OVERLAY_SCRIPT.includes('base + "/_active"'), "beacon path not built from base");
});

check("every element the script looks up exists in the markup", () => {
  // A rename in the markup that misses the script leaves a dead overlay with no
  // error anywhere — the lookups just return null.
  const ids = [...OVERLAY_SCRIPT.matchAll(/getElementById\("([^"]+)"\)/g)].map((m) => m[1]);
  assert.ok(ids.length >= 8, `only ${ids.length} lookups found`);

  for (const id of ids) {
    assert.ok(OVERLAY.includes(`id="${id}"`), `markup has no element with id="${id}"`);
  }
});

check("it guards against its own elements being missing", () => {
  // The page it is injected into is not ours. If the host app ever clears the
  // body, the script must fail quietly rather than throw on every tick.
  assert.ok(OVERLAY_SCRIPT.includes("if (!dock || !idle) return;"), "no guard");
});

check("it reports real input only", () => {
  for (const event of ["keydown", "mousedown", "wheel", "touchstart", "pointerdown"]) {
    assert.ok(OVERLAY_SCRIPT.includes(`"${event}"`), `missing ${event}`);
  }
  // A timer or a playing video is not somebody being there.
  for (const wrong of ["mousemove", "visibilitychange", "timeupdate"]) {
    assert.ok(!OVERLAY_SCRIPT.includes(`"${wrong}"`), `${wrong} would count as presence`);
  }
});

check("the auto-close switch starts ON and is not persisted", () => {
  // Off means the meter can no longer stop itself. A remembered preference is
  // one somebody sets once and is billed for weeks later, so the safe state has
  // to be the one every page load starts in.
  assert.ok(OVERLAY_SCRIPT.includes("var holding = false;"), "hold does not default to off");

  for (const store of ["localStorage", "sessionStorage", "document.cookie"]) {
    assert.ok(!OVERLAY_SCRIPT.includes(store), `${store} would make the hold outlive a reload`);
  }
});

check("holding the session open keeps the beacon firing", () => {
  // The server closes a session on the ABSENCE of activity pings, so continuing
  // to send them IS the hold. If this gate is ever dropped back to the plain
  // `Date.now() - last > CLOSE`, the switch turns into a button that silences
  // the warning and then lets the session die anyway.
  assert.ok(
    OVERLAY_SCRIPT.includes("if (!holding && Date.now() - last > CLOSE) return;"),
    "the beacon is not gated on the hold",
  );
});

check("holding the session open suppresses the idle warning", () => {
  assert.ok(OVERLAY_SCRIPT.includes("if (!holding && quiet > WARN) {"), "warning not gated on hold");
});

check("the switch does not toggle the card shut underneath itself", () => {
  // The pill's own click handler opens and closes the card. Without this the
  // press lands on both and the card shuts on every toggle.
  assert.ok(OVERLAY_SCRIPT.includes("event.stopPropagation();"), "click would bubble to the pill");
});

check("it is anchored bottom-left", () => {
  assert.ok(/#bw-dock\{[^}]*left:\s*\d/.test(OVERLAY), "not anchored left");
  assert.ok(/#bw-dock\{[^}]*bottom:\s*\d/.test(OVERLAY), "not anchored bottom");
});

check("withOverlay injects before </body>", () => {
  const out = withOverlay("<html><body><div id=app></div></body></html>");
  assert.ok(out.includes("bw-dock"), "overlay missing");
  assert.ok(out.indexOf("bw-dock") < out.indexOf("</body>"), "injected after </body>");
});

check("withOverlay still appends when there is no </body>", () => {
  const out = withOverlay("<div>fragment</div>");
  assert.ok(out.includes("bw-dock"));
});

check("the markup has no duplicate ids", () => {
  const ids = [...OVERLAY.matchAll(/id="([^"]+)"/g)].map((m) => m[1]);
  const seen = new Set();
  for (const id of ids) {
    assert.ok(!seen.has(id), `duplicate id="${id}" — getElementById returns only the first`);
    seen.add(id);
  }
});

console.log(
  failures === 0
    ? `\nPASS: ${checks}/${checks} overlay checks hold`
    : `\nFAIL: ${failures}/${checks}`,
);
process.exit(failures === 0 ? 0 : 1);
