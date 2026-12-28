/**
 * Every page the browser service renders itself.
 *
 *   /        a plain description of what this service is
 *   /rules   the house rules, which every browser opens on startup
 *   status   the end-of-session screens: expired, out of tokens, throttled,
 *            offline, blocked search
 *
 * ============================================================================
 * SERVED FROM TWO PLACES, ON PURPOSE, FROM ONE SOURCE.
 * ============================================================================
 *
 * The router serves these to the public internet. The proxy ALSO answers the
 * first two directly for the caged browsers, because a browser in the cage
 * cannot reach b-casino.otmstudio.xyz the long way round: there is no tunnel
 * ingress for that hostname yet, and once Cloudflare Access is in front of it a
 * container would hit a login wall it can never pass. A startup page that fails
 * to load is worse than no startup page.
 *
 * Both paths render THIS module, so the rules a player is shown are the same
 * rules whichever way they arrive.
 *
 * NOTHING EXTERNAL LOADS. Fonts, styles, the mark and the favicon are all
 * inline, because the one client guaranteed to render these is a browser that
 * can reach nothing but the proxy. A stylesheet link would leave these pages
 * unstyled in exactly the place they matter most.
 */

import { TOKENS_PER_MINUTE } from "../shared/browser-policy.mjs";
import { MAKER } from "../shared/maker.mjs";

/** Where players come from, and where these pages send them back to. */
const CASINO = (process.env.CASINO_APP_URL ?? "https://casino.otmstudio.xyz").replace(/\/+$/, "");

/**
 * The casino's mark: a low sun over three boards of the pier.
 *
 * The same drawing as the casino's favicon, kept here as a string rather than
 * read from the app's public directory — this container has no access to it,
 * and a favicon that 404s shows a browser's default page icon, which is the one
 * thing a branded tab must not do.
 */
const MARK_SVG =
  '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 32 32">' +
  '<rect width="32" height="32" rx="7" fill="#1b2340"/>' +
  '<circle cx="16" cy="13" r="6.6" fill="#ff8a5c"/>' +
  '<g stroke="#ffd166" stroke-width="2.4" stroke-linecap="round">' +
  '<path d="M4.5 22.5h23"/><path d="M6.5 26h19"/><path d="M9.5 29.5h13"/></g></svg>';

/**
 * The favicon, inline.
 *
 * `#` has to be percent-encoded or the browser treats the rest of the data URI
 * as a fragment and the icon silently does not load — the classic way an inline
 * SVG favicon "works on my machine" and nowhere else.
 */
const FAVICON = `data:image/svg+xml,${MARK_SVG.replace(/#/g, "%23").replace(/"/g, "'")}`;

/**
 * A canary for the trustworthy-origin flag.
 *
 * ============================================================================
 * IT REPORTS ONLY WHEN SOMETHING IS WRONG.
 * ============================================================================
 *
 * These pages are served over plain http by the proxy and never leave the
 * machine, so Chromium is told to treat their origins as trustworthy
 * (--unsafely-treat-insecure-origin-as-secure, set in the compose file). If
 * that flag is ever dropped, every new tab and every search silently starts
 * saying "Not secure" again — and nobody notices until a player complains,
 * which is exactly how it went the first time.
 *
 * So the page asks the browser whether it agrees, and only makes a request if
 * the answer is no. A quiet log means the flag is doing its job; a line in the
 * log names the regression the moment it happens.
 */
const SECURE_CANARY =
  "try{if(!window.isSecureContext){" +
  "new Image().src='/insecure-origin?o='+encodeURIComponent(location.origin);" +
  "}}catch(e){}";

const STYLE = `
  *{box-sizing:border-box}
  body{margin:0;font:16px/1.65 ui-sans-serif,system-ui,-apple-system,"Segoe UI",sans-serif;
       background:#faf7f2;color:#2f2a24}
  .wrap{max-width:52rem;margin:0 auto;padding:2.5rem 1.25rem 4rem}
  header{border-bottom:3px solid #f0e6d8;padding-bottom:1.25rem;margin-bottom:2rem}
  .mark{display:inline-flex;align-items:center;gap:.6rem;font-weight:900;letter-spacing:-.02em;
        font-size:1.35rem;color:#2f2a24;text-decoration:none}
  .mark svg{flex:none;width:30px;height:30px;border-radius:7px}
  h1{font-size:2.1rem;line-height:1.15;letter-spacing:-.02em;margin:.9rem 0 .5rem;font-weight:900}
  h2{font-size:1.05rem;margin:2.25rem 0 .75rem;font-weight:900;text-transform:uppercase;
     letter-spacing:.06em;color:#8b8175}
  p{margin:0 0 1rem;color:#4a423a}
  .lede{font-size:1.12rem;color:#3a332c}
  strong{color:#2f2a24}
  .rule{display:flex;gap:1rem;padding:1.1rem 0;border-bottom:2px solid #f0e6d8}
  .rule:last-child{border-bottom:0}
  .n{flex:none;width:2.2rem;height:2.2rem;border-radius:.7rem;display:grid;place-items:center;
     font-weight:900;font-size:.95rem;background:#fdeee9;color:#e2674a;border:2px solid #f6d3c8}
  .rule h3{margin:.15rem 0 .3rem;font-size:1rem;font-weight:800}
  .rule p{margin:0;font-size:.93rem;color:#5a5147}
  .hard .n{background:#fbe9e9;color:#c0392b;border-color:#f0c4c0}
  .cards{display:grid;gap:.75rem;grid-template-columns:repeat(auto-fit,minmax(14rem,1fr));margin:1.25rem 0}
  .card{border:2px solid #f0e6d8;border-radius:.9rem;padding:1rem;background:#fffdfa}
  .card h3{margin:0 0 .35rem;font-size:.95rem;font-weight:800}
  .card p{margin:0;font-size:.88rem;color:#5a5147}
  .price{display:inline-flex;align-items:baseline;gap:.4rem;background:#fff8e8;border:2px solid #f5e0b0;
         border-radius:.7rem;padding:.55rem .9rem;font-weight:900}
  .price span{font-weight:600;font-size:.85rem;color:#8b8175}
  footer{margin-top:3rem;padding-top:1.25rem;border-top:3px solid #f0e6d8;font-size:.82rem;color:#8b8175}
  a{color:#2f7d8c}
  .note{background:#fffdfa;border:2px solid #f0e6d8;border-left:5px solid #e2674a;
        border-radius:.6rem;padding:.9rem 1rem;font-size:.9rem;margin:1.25rem 0}

  /* ---- status screens ---- */
  .status{min-height:100vh;display:grid;place-items:center;padding:1.5rem}
  .panel{max-width:32rem;width:100%;text-align:center;background:#fffdfa;
         border:2px solid #f0e6d8;border-radius:1.2rem;padding:2.25rem 1.75rem;
         box-shadow:0 12px 40px -24px rgba(47,42,36,.4)}
  .glyph{width:4.5rem;height:4.5rem;margin:0 auto 1.1rem;border-radius:1.1rem;
         display:grid;place-items:center;border:3px solid}
  .glyph svg{width:2.1rem;height:2.1rem}
  .panel h1{font-size:1.55rem;margin:0 0 .55rem}
  .panel p{font-size:.97rem;color:#5a5147;margin:0 0 .9rem}
  .panel p:last-of-type{margin-bottom:0}
  .btn{display:inline-block;margin-top:1.4rem;background:#e2674a;color:#fff;text-decoration:none;
       font-weight:800;padding:.7rem 1.4rem;border-radius:.7rem;border:2px solid #cf5a3f}
  .btn:hover{background:#cf5a3f}
  .meta{margin-top:1.2rem;font-size:.8rem;color:#a09587}
  .amber .glyph{border-color:#f5c26b;background:#fff8e8;color:#b8801f}
  .rose  .glyph{border-color:#f0c4c0;background:#fbe9e9;color:#c0392b}
  .sea   .glyph{border-color:#bcd9df;background:#eef7f9;color:#2f7d8c}
`;

function shell(title, body, { bare = false, reload = 0 } = {}) {
  return `<!doctype html>
<html lang="en"><head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="robots" content="noindex,nofollow">
<link rel="icon" href="${FAVICON}">
<link rel="apple-touch-icon" href="${FAVICON}">
<meta name="theme-color" content="#1b2340">
${reload ? `<meta http-equiv="refresh" content="${reload}">` : ""}
<title>${title}</title>
<style>${STYLE}</style>
<script>${SECURE_CANARY}</script>
</head><body>${
    bare
      ? body
      : `<div class="wrap">
<header><a class="mark" href="/">${MARK_SVG} Boardwalk Browser</a></header>
${body}
<footer>A <a href="${MAKER.url}">${MAKER.name}</a> project &middot; play-money arcade &middot;
<a href="/rules">House rules</a></footer>
</div>`
  }</body></html>`;
}

/* -------------------------------------------------------------------------- */
/* Status screens                                                              */
/* -------------------------------------------------------------------------- */

const GLYPHS = {
  clock:
    '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" ' +
    'stroke-linecap="round"><circle cx="12" cy="12" r="9"/><path d="M12 7v5.5l3.5 2"/></svg>',
  coin:
    '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" ' +
    'stroke-linecap="round"><circle cx="12" cy="12" r="9"/><path d="M9.5 9.5h5M9.5 14.5h5' +
    'M12 7v10"/></svg>',
  shield:
    '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" ' +
    'stroke-linecap="round" stroke-linejoin="round"><path d="M12 2.8 4.5 6v6c0 4.5 3.1 8 ' +
    '7.5 9.2 4.4-1.2 7.5-4.7 7.5-9.2V6L12 2.8Z"/><path d="M12 8.5v4M12 16h.01"/></svg>',
  plug:
    '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" ' +
    'stroke-linecap="round"><path d="M9 3v6M15 3v6M7 9h10v3a5 5 0 0 1-10 0V9ZM12 17v4"/></svg>',
  question:
    '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" ' +
    'stroke-linecap="round"><circle cx="12" cy="12" r="9"/><path d="M9.6 9.4a2.5 2.5 0 1 1 ' +
    '3.4 2.3c-.6.3-1 .9-1 1.6v.3M12 17h.01"/></svg>',
};

/**
 * One shape for every way a session can end.
 *
 * ============================================================================
 * EACH SCREEN SAYS WHAT HAPPENED, THEN WHAT TO DO. IN THAT ORDER.
 * ============================================================================
 *
 * These replaced five one-line pages that all read roughly "Session ended" in
 * Times New Roman on a white background. They looked like the service had
 * crashed, which is the worst possible reading of a browser that simply hit its
 * time limit — and because they were indistinguishable, somebody who had merely
 * run out of tokens would go and re-issue a link that was never the problem.
 *
 * So the distinctions are load-bearing, not decoration: the reason is in the
 * headline, the fix is in the button, and the tone matches the severity. Amber
 * for "this is normal and expected", rose for "you did something we stopped",
 * sea for "this is on us".
 */
function statusPage({ title, glyph, tone, heading, lines, action, meta, reload }) {
  const body = `<div class="status"><div class="panel ${tone}">
  <div class="glyph">${GLYPHS[glyph]}</div>
  <h1>${heading}</h1>
  ${lines.map((line) => `<p>${line}</p>`).join("\n  ")}
  ${action ? `<a class="btn" href="${action.href}">${action.label}</a>` : ""}
  ${meta ? `<p class="meta">${meta}</p>` : ""}
</div></div>`;

  return shell(title, body, { bare: true, reload });
}

/** The link is expired, revoked, or simply wrong. */
export function endedPage() {
  return statusPage({
    title: "Session ended — Boardwalk Browser",
    glyph: "clock",
    tone: "amber",
    heading: "This session has ended",
    lines: [
      "The link you used is no longer live. Sessions end when they time out, when you close " +
        "them, or when you open a newer one — <strong>taking a new link always retires the " +
        "old</strong>, so an older tab will land here.",
      "Nothing is lost. Your browser keeps its history and logins, and a new session picks up " +
        "exactly where this one left off.",
    ],
    action: { href: `${CASINO}/browser`, label: "Get a new link" },
    meta: "Links are shown once, so if you have lost yours, opening a new one is the fix.",
  });
}

/** The meter ran out mid-session. */
export function brokePage() {
  return statusPage({
    title: "Out of tokens — Boardwalk Browser",
    glyph: "coin",
    tone: "amber",
    heading: "You ran out of tokens",
    lines: [
      `The browser is rented at <strong>${TOKENS_PER_MINUTE} tokens a minute</strong> and your ` +
        "balance reached the end of what it could cover, so the session closed itself.",
      "<strong>Nothing is owed.</strong> The meter stops the moment it cannot be paid — it never " +
        "runs you negative and there is no bill waiting.",
      "Top up on the boardwalk and open a new session whenever you like.",
    ],
    action: { href: `${CASINO}/rewards`, label: "Get more tokens" },
    meta: "The meter runs whenever a session is open, so closing it when you finish is the cheapest habit.",
  });
}

/** Too many wrong keys against one slot. */
export function throttledPage() {
  return statusPage({
    title: "Too many attempts — Boardwalk Browser",
    glyph: "shield",
    tone: "rose",
    heading: "Too many attempts",
    lines: [
      "Several wrong keys have been tried against this address in the last minute, so it is " +
        "closed to new attempts for a short while.",
      "If this was you mistyping, wait a minute and use the full link exactly as it was given — " +
        "the key is long on purpose and is not meant to be typed by hand.",
    ],
    action: { href: `${CASINO}/browser`, label: "Back to the boardwalk" },
    meta: "Repeated attempts are recorded.",
  });
}

/** The pool member behind a valid session is not answering. */
export function offlinePage() {
  return statusPage({
    title: "Browser unavailable — Boardwalk Browser",
    glyph: "plug",
    tone: "sea",
    reload: 4,
    heading: "Your browser is starting",
    lines: [
      "It is not answering yet. This page tries again by itself every few seconds.",
      "If this takes longer than a minute, close it on the casino's Browser page and open it again.",
    ],
    action: { href: `${CASINO}/browser`, label: "To the Browser page" },
    meta: "What was saved of your browser is not affected.",
  });
}

/** This account may not use the browsers. */
export function bannedPage() {
  return statusPage({
    title: "Not available — Boardwalk Browser",
    glyph: "shield",
    tone: "rose",
    heading: "The browsers are not available to you",
    lines: [
      "An operator has barred this account from the browsers. The rest of the boardwalk still " +
        "works — the games, the tables and your balance are untouched.",
      "If you think this is wrong, ask an operator.",
    ],
    action: { href: `${CASINO}/`, label: "Back to the boardwalk" },
  });
}

/** The whole feature has been switched off by an operator. */
export function pausedPage() {
  return statusPage({
    title: "Browsers are off — Boardwalk Browser",
    glyph: "plug",
    tone: "sea",
    heading: "Browsers are switched off",
    lines: [
      "The operators have paused the browsers for everyone. This is not about your account and " +
        "nothing has been taken from it — the meter stops when a session ends.",
      "Try again a little later.",
    ],
    action: { href: `${CASINO}/`, label: "Back to the boardwalk" },
  });
}

/** An address that is not a session at all. */
export function notFoundPage() {
  return statusPage({
    title: "Not found — Boardwalk Browser",
    glyph: "question",
    tone: "sea",
    heading: "Nothing here",
    lines: [
      "That address is not a browser session. Session links look like " +
        "<strong>/u/000000/…</strong> and are handed out one at a time from the boardwalk.",
    ],
    action: { href: "/", label: "What is this?" },
  });
}

/** A search the watchdog refused. */
export function blockedSearchPage(term, reason) {
  const safe = String(term)
    .slice(0, 120)
    .replace(/[<>&"']/g, (character) => `&#${character.charCodeAt(0)};`);

  return statusPage({
    title: "Search blocked — Boardwalk Browser",
    glyph: "shield",
    tone: "rose",
    heading: "That search is blocked",
    lines: [
      `You searched for <strong>${safe}</strong>.`,
      `It was refused: <strong>${reason}</strong>.`,
      "Every search made in this browser is recorded and can be read by the operators, including " +
        "this one. That is not a punishment for the search — it is how the browser works, and it " +
        "is written on the rules page.",
    ],
    action: { href: "http://b-casino.otmstudio.xyz/rules", label: "Read the house rules" },
  });
}

/* -------------------------------------------------------------------------- */
/* The hostname's own pages                                                    */
/* -------------------------------------------------------------------------- */

/**
 * The startup page.
 *
 * ============================================================================
 * WRITTEN TO BE READ, NOT TO BE CLICKED PAST.
 * ============================================================================
 *
 * This is what opens in every browser on startup, so it is the one moment where
 * telling someone the rules actually works. Two things follow from that:
 *
 *  - Every rule says WHAT IS RECORDED in plain words. A watchdog nobody was
 *    told about is surveillance; a watchdog everybody was told about is a house
 *    rule, and being told is also the only thing that makes it a deterrent.
 *  - The limits are stated as facts, not warnings. "Page contents are not read"
 *    is as important to say as "every search is logged" — a rule sheet that
 *    only lists the watching reads as a threat, and people stop believing the
 *    parts that protect them.
 */
export function rulesPage() {
  const rules = [
    {
      title: "Every search is recorded",
      body:
        "Whatever you type into the search box is written down against your account, and the " +
        "operators can read it. This is not a side effect of something else — it is what this " +
        "browser is.",
    },
    {
      title: "Some searches are refused",
      body:
        "A short list of categories is blocked outright, and a blocked search is recorded like " +
        "any other. You will see a page telling you it was blocked and why.",
    },
    {
      title: "Sites are logged by name, not by content",
      body:
        "The address of every site you open is recorded — the hostname, like example.com, and " +
        "nothing more. What you do on that site is not.",
    },
    {
      title: "Page contents are never read",
      body:
        "Encrypted traffic passes through without being opened. What you type into a site stays " +
        "between you and that site. Nobody here can read your messages, your passwords or your " +
        "email.",
    },
    {
      title: `It costs ${TOKENS_PER_MINUTE} tokens a minute`,
      body:
        "The same tokens you gamble with. The meter runs while the session is open, whether or " +
        "not you are looking at it, so close it when you are done. Run out and the session simply " +
        "ends — nothing is owed.",
    },
    {
      title: "Your link is a password",
      body:
        "Anyone holding the address can drive your browser. Do not share it, do not post it. " +
        "Open a new one from the boardwalk and the old link stops working immediately.",
    },
    {
      title: "This browser remembers",
      body:
        "Your logins, history, bookmarks and tabs are saved when it closes and are back the next " +
        "time, for 30 days. They are encrypted, but they are on the casino's server, so do not " +
        "sign into your bank. On the casino's Browser page you can turn this off or clear it.",
    },
    {
      title: "It cannot reach anything local",
      body:
        "The machine's own network is unreachable from here, and downloads, camera, microphone " +
        "and printing are switched off. Those are not restrictions on you; they are what makes " +
        "handing out a browser on somebody else's machine reasonable at all.",
    },
    {
      hard: true,
      title: "Illegal material ends the account",
      body:
        "Looking for material involving children, or for ways to hurt people, is refused, " +
        "recorded, and the end of your account here. There is no warning step.",
    },
  ];

  const list = rules
    .map(
      (rule, index) => `<div class="rule${rule.hard ? " hard" : ""}">
  <div class="n">${index + 1}</div>
  <div><h3>${rule.title}</h3><p>${rule.body}</p></div>
</div>`,
    )
    .join("\n");

  return shell(
    "House rules — Boardwalk Browser",
    `<h1>House rules</h1>
<p class="lede">This browser runs on the boardwalk's machine, not yours. That is the whole
appeal and it is also why there are rules. They are short, and they are all true.</p>
<div class="note"><strong>The short version:</strong> your searches are written down and
some are blocked; the sites you visit are logged by name; what you type into those sites is
not read by anyone here; and it costs ${TOKENS_PER_MINUTE} tokens a minute while it is open.</div>
${list}`,
  );
}

/**
 * The public front page.
 *
 * Says what the thing is and what it costs, and is honest about the watching
 * rather than burying it — someone deciding whether to use this should be able
 * to decide before they spend a token, not after.
 */
export function marketingPage() {
  return shell(
    "Boardwalk Browser",
    `<h1>A browser that isn't on your computer.</h1>
<p class="lede">Boardwalk Browser is a real Chromium running on the arcade's own machine.
You drive it from any device, through this page. Nothing is installed, nothing is
downloaded, and when the session ends it was never on your hardware at all.</p>

<p class="price">${TOKENS_PER_MINUTE} tokens <span>per minute</span></p>

<h2>What it is</h2>
<div class="cards">
  <div class="card"><h3>Yours alone</h3>
    <p>Each player gets their own browser at their own private address, with its own history
    and logins, and it comes back the way you left it.</p></div>
  <div class="card"><h3>Paid by the minute</h3>
    <p>Rented in the same tokens you gamble with. The meter runs while it is open and stops
    when you close it. Run out and it simply ends.</p></div>
  <div class="card"><h3>Sealed off</h3>
    <p>It cannot reach the machine's own network or anything else in the building. Downloads,
    camera, microphone and printing are switched off.</p></div>
</div>

<h2>What is watched, plainly</h2>
<p>This is a supervised browser and it does not pretend otherwise.
<strong>Every search you make is recorded</strong> against your account and can be read by the
operators, and a small number of categories are blocked outright.
<strong>The address of every site you open is logged</strong> — the hostname, nothing more.</p>
<p>What is <em>not</em> collected matters just as much:
<strong>the contents of pages are never read.</strong> Encrypted traffic passes through
untouched, so what you type into a site stays between you and that site. Doing otherwise would
mean installing a certificate that let us read everything you type, including passwords, and
that is not what a watchdog needs.</p>

<div class="note">Your browser is saved for your next visit, encrypted, for 30 days. You can turn
that off or clear it at any time. It is still somebody else's computer: convenient for looking
things up, wrong for your bank.</div>

<h2>Getting one</h2>
<p>Open the boardwalk, go to <strong>Browser</strong>, and take a link. It is shown once and
works like a password — anyone holding it can drive your browser, so keep it to yourself.</p>
<p><a href="/rules">Read the house rules</a> before you start.</p>`,
  );
}
