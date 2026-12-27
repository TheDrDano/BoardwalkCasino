import {
  ACTIVITY_PING_MS,
  IDLE_CLOSE_MS,
  IDLE_WARN_MS,
  TOKENS_PER_MINUTE,
} from "../shared/browser-policy.mjs";

/**
 * The session overlay, injected into the browser's own page.
 *
 * ============================================================================
 * ITS OWN MODULE BECAUSE ESCAPING KILLED THE LAST VERSION OUTRIGHT.
 * ============================================================================
 *
 * This used to be a template literal inside router.mjs, edited through patch
 * scripts. A regex in it — `location.pathname.replace(/\/+$/, "")` — came out
 * the other end of those layers as `/\\/+$/`, which is not a valid regex
 * literal. The whole script then failed to parse, so NOTHING ran: the tab was
 * in the DOM but completely dead. No cost, no idle warning, and no activity
 * beacon, which in turn meant every session idled out after five minutes no
 * matter how much somebody was using it.
 *
 * It looked like a styling problem. It was a syntax error.
 *
 * Two rules follow, and they are why this file exists:
 *
 *  1. THE INJECTED SCRIPT CONTAINS NO BACKSLASHES. Not in a regex, not in an
 *     escape sequence. Trailing slashes are trimmed with a loop, and any
 *     character that would need escaping is written as an HTML entity instead.
 *  2. It lives in a real file, edited directly, so there is exactly one layer
 *     between what is written and what is served.
 *
 * scripts/test-overlay.mjs parses the output on every `npm test`, so a repeat
 * of this cannot ship.
 */

/**
 * Bottom-left, collapsed to a pill.
 *
 * The corner was asked for and it is also the right corner: the browser's own
 * toolbar and scrollbar live along the top and right, and a stream fills the
 * middle. Bottom-left is the only edge that is reliably nobody else's.
 *
 * Collapsed it shows the running cost and nothing else — enough to notice,
 * small enough to ignore on a browser somebody is actually trying to use.
 * Hover or tap and it opens upward with the detail.
 */
const STYLE = `
#bw-dock{position:fixed;left:14px;bottom:14px;z-index:2147483646;
  font:600 12px/1.4 ui-sans-serif,system-ui,-apple-system,"Segoe UI",sans-serif;
  color:#fff;user-select:none}
#bw-pill{display:inline-flex;align-items:center;gap:8px;cursor:pointer;
  background:rgba(27,35,64,.93);border:1px solid rgba(255,209,102,.5);
  border-radius:999px;padding:7px 13px;backdrop-filter:blur(4px);
  box-shadow:0 8px 24px -12px rgba(0,0,0,.75)}
#bw-pill .dot{width:7px;height:7px;border-radius:50%;background:#7ec87e;flex:none;
  transition:background .3s}
#bw-pill .dot.warn{background:#ffd166}
#bw-pill b{color:#ffd166;font-weight:800;font-variant-numeric:tabular-nums}

#bw-card{position:absolute;left:0;bottom:calc(100% + 8px);width:212px;
  background:rgba(27,35,64,.97);border:1px solid rgba(255,209,102,.5);
  border-radius:12px;padding:13px 14px;backdrop-filter:blur(6px);
  box-shadow:0 16px 40px -18px rgba(0,0,0,.8);
  opacity:0;visibility:hidden;transform:translateY(6px);
  transition:opacity .2s ease,transform .2s ease,visibility .2s;will-change:transform}
#bw-dock:hover #bw-card,#bw-dock.open #bw-card{opacity:1;visibility:visible;transform:translateY(0)}
#bw-card h3{margin:0 0 10px;font-size:10.5px;letter-spacing:.1em;text-transform:uppercase;
  color:#ffd166;font-weight:800}
#bw-card .row{display:flex;justify-content:space-between;gap:10px;margin:0 0 6px;
  color:rgba(255,255,255,.72);font-weight:600}
#bw-card .row b{color:#fff;font-weight:800;font-variant-numeric:tabular-nums}
#bw-card .foot{margin:10px 0 0;padding-top:9px;border-top:1px solid rgba(255,255,255,.15);
  color:rgba(255,255,255,.58);font-size:10.5px;line-height:1.5;font-weight:500}

/* The auto-close switch. It spends money when it is off, so it is styled to be
   noticed rather than to blend in: amber when held, matching the idle warning
   it suppresses. */
#bw-card .toggle{display:flex;align-items:center;justify-content:space-between;gap:10px;
  margin:10px 0 0;padding-top:9px;border-top:1px solid rgba(255,255,255,.15);
  color:rgba(255,255,255,.72);font-weight:600}
#bw-keep{font:inherit;font-weight:800;cursor:pointer;border-radius:999px;padding:4px 12px;
  background:rgba(255,255,255,.1);border:1px solid rgba(255,255,255,.28);color:#fff;
  transition:background .2s,border-color .2s,color .2s}
#bw-keep:hover{background:rgba(255,255,255,.18)}
#bw-keep.held{background:#ffd166;border-color:#ffd166;color:#241d09}

/* HELD rides on the collapsed pill too. The card is hidden most of the time, so
   without this the only sign that the meter can no longer stop itself is behind
   a hover. */
#bw-pill .tag{display:none;background:#ffd166;color:#241d09;font-weight:800;font-size:10px;
  letter-spacing:.04em;border-radius:999px;padding:1px 7px}
#bw-dock.held #bw-pill .tag{display:inline-block}
#bw-dock.held #bw-pill{border-color:#ffd166}

/* The idle warning stays full-screen: it is the one thing that must not be
   possible to miss, because ignoring it ends the session. */
#bw-idle{position:fixed;inset:0;z-index:2147483647;display:none;
  place-items:center;background:rgba(20,17,14,.82);backdrop-filter:blur(4px);
  font:16px/1.6 ui-sans-serif,system-ui,sans-serif}
#bw-idle.on{display:grid}
#bw-idle .card{background:#fffdfa;color:#2f2a24;max-width:26rem;text-align:center;
  border-radius:16px;padding:26px 24px;border:2px solid #f5c26b;
  box-shadow:0 24px 60px -30px rgba(0,0,0,.7)}
#bw-idle h2{margin:0 0 8px;font-size:1.25rem;font-weight:900}
#bw-idle p{margin:0 0 6px;color:#5a5147;font-size:.95rem}
#bw-idle .count{font-size:2.1rem;font-weight:900;color:#e2674a;margin:10px 0 4px}
@media (max-width:640px){#bw-card{width:184px}}
`;

/**
 * The injected script.
 *
 * NO BACKSLASHES ANYWHERE IN HERE. See the header — one regex escape is what
 * silently killed the previous version.
 */
const SCRIPT = `(function(){
  var TOKENS = ${TOKENS_PER_MINUTE};
  var WARN = ${IDLE_WARN_MS};
  var CLOSE = ${IDLE_CLOSE_MS};
  var PING = ${ACTIVITY_PING_MS};

  // Trailing slashes trimmed with a loop rather than a regex, deliberately.
  var base = location.pathname;
  while (base.length > 1 && base.charAt(base.length - 1) === "/") {
    base = base.slice(0, base.length - 1);
  }

  var started = Date.now();
  var last = Date.now();
  var closed = false;

  var dock = document.getElementById("bw-dock");
  var pill = document.getElementById("bw-pill");
  var dot = document.getElementById("bw-dot");
  var strip = document.getElementById("bw-strip");
  var spend = document.getElementById("bw-spend");
  var time = document.getElementById("bw-time");
  var idlein = document.getElementById("bw-idlein");
  var idle = document.getElementById("bw-idle");
  var count = document.getElementById("bw-count");
  var keep = document.getElementById("bw-keep");
  var foot = document.getElementById("bw-foot");

  if (!dock || !idle) return;

  // Tap opens it where there is no hover.
  pill.addEventListener("click", function () { dock.classList.toggle("open"); });

  /**
   * ==========================================================================
   * HOLDING THE SESSION OPEN. OFF BY DEFAULT, AND NOT REMEMBERED.
   * ==========================================================================
   *
   * Auto-close exists so a browser nobody is looking at stops charging. Turning
   * it off is a legitimate thing to want -- reading something long, watching
   * something, leaving a page open on purpose -- but it means the meter can no
   * longer stop itself, so it is treated as a deliberate act every time:
   *
   *  - It starts ON at every page load and is stored NOWHERE. Reloading resets
   *    it to the safe setting. A preference that survives is a preference
   *    somebody sets once and gets billed for weeks later.
   *  - While it is off, HELD sits on the collapsed pill, which is the part that
   *    is visible when the card is not hovered.
   *
   * It is not unlimited. The server still bills every minute and ends the
   * session when the balance cannot cover the next one, so the worst case is a
   * spent balance rather than a debt.
   */
  var holding = false;

  function setHold(next) {
    holding = next;
    keep.textContent = holding ? "Off" : "On";
    keep.className = holding ? "held" : "";

    if (holding) {
      dock.classList.add("held");
      // Clear any warning already on screen and restart the clock, so turning
      // it off mid-countdown does not leave the overlay showing a stale one.
      idle.className = "";
    } else {
      dock.classList.remove("held");
    }

    // Either direction counts as somebody being there -- they just pressed it.
    last = Date.now();

    foot.textContent = holding
      ? "Auto-close is off, so this stays open and keeps charging until you close it or run out of tokens."
      : "The meter runs while this is open, even if you are not looking. Close it from the boardwalk when you are done.";

    tick();
  }

  if (keep) {
    keep.addEventListener("click", function (event) {
      // The pill's own click handler would otherwise toggle the card shut
      // underneath the press.
      event.stopPropagation();
      setHold(!holding);
    });
  }

  function touch() {
    last = Date.now();
    if (idle.className.indexOf("on") !== -1) idle.className = "";
  }

  // Real input only. Not timers, not video, not animation — none of those are
  // somebody being there, and counting them would defeat the whole point.
  var events = ["keydown", "mousedown", "wheel", "touchstart", "pointerdown"];
  for (var i = 0; i < events.length; i++) {
    window.addEventListener(events[i], touch, { passive: true, capture: true });
  }

  function clock(ms) {
    var s = Math.floor(ms / 1000);
    var m = Math.floor(s / 60);
    var r = s % 60;
    return m + ":" + (r < 10 ? "0" + r : r);
  }

  function tick() {
    if (closed) return;

    var quiet = Date.now() - last;
    var open = Date.now() - started;

    if (!holding && quiet > WARN) {
      idle.className = "on";
      var left = Math.max(0, Math.ceil((CLOSE - quiet) / 1000));
      count.textContent = left + "s";
      if (left <= 0) {
        closed = true;
        idle.getElementsByTagName("h2")[0].textContent = "Session ended";
      }
    }

    // The same rounding the server bills by: part of a minute is a minute.
    var minutes = Math.max(1, Math.ceil(open / 60000));
    var cost = minutes * TOKENS;

    strip.textContent = cost.toLocaleString() + " tokens";
    spend.textContent = cost.toLocaleString();
    time.textContent = clock(open);

    var untilIdle = Math.max(0, CLOSE - quiet);
    idlein.textContent = holding ? "held open" : untilIdle > 0 ? clock(untilIdle) : "now";
    dot.className = !holding && quiet > WARN / 2 ? "dot warn" : "dot";
  }

  setInterval(tick, 1000);
  tick();

  // Only tells the server that somebody is HERE. It cannot extend a session the
  // server has already ended, and it carries nothing else.
  setInterval(function () {
    if (closed) return;
    // Held open: keep reporting presence so the server does not idle it out.
    // This is the whole mechanism -- the server closes on the ABSENCE of these,
    // so continuing to send them is what holds the session, and stopping is
    // what lets it end. There is nothing else to keep in step.
    if (!holding && Date.now() - last > CLOSE) return;
    try { navigator.sendBeacon(base + "/_active", ""); } catch (e) {}
  }, PING);
})();`;

const MARKUP = `
<div id="bw-dock">
  <div id="bw-card">
    <h3>This session</h3>
    <p class="row"><span>Spent</span><b id="bw-spend">0</b></p>
    <p class="row"><span>Open for</span><b id="bw-time">0:00</b></p>
    <p class="row"><span>Rate</span><b>${TOKENS_PER_MINUTE}/min</b></p>
    <p class="row"><span>Idle in</span><b id="bw-idlein">&ndash;</b></p>
    <div class="toggle"><span>Auto-close</span><button type="button" id="bw-keep">On</button></div>
    <p class="foot" id="bw-foot">The meter runs while this is open, even if you are not looking.
    Close it from the boardwalk when you are done.</p>
  </div>
  <div id="bw-pill"><i class="dot" id="bw-dot"></i><span id="bw-strip">0 tokens</span><span class="tag">HELD</span></div>
</div>

<div id="bw-idle"><div class="card">
  <h2>Still there?</h2>
  <p>This browser costs <b>${TOKENS_PER_MINUTE} tokens a minute</b> while it is open.</p>
  <div class="count" id="bw-count"></div>
  <p>Press any key or move the mouse to carry on.</p>
</div></div>
`;

/** The whole overlay: styles, markup and behaviour. */
export const OVERLAY = `<style>${STYLE}</style>${MARKUP}<script>${SCRIPT}</script>`;

/** Just the behaviour, so a test can parse it without an HTML parser. */
export const OVERLAY_SCRIPT = SCRIPT;

/** Adds the overlay to an HTML document, just before it closes. */
export function withOverlay(html) {
  return html.includes("</body>")
    ? html.replace("</body>", `${OVERLAY}</body>`)
    : html + OVERLAY;
}
