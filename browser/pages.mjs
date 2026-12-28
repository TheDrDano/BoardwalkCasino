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

/** The casino's own colours, for day and for night. This can't see the choice made on the casino,
 * which is another address, so it goes by what the device prefers. */
const STYLE = `
  :root{color-scheme:light;--ground:#fbf3e6;--paper:#fffdfa;--mist:#f6eee1;--line:#e6d9c6;--ink:#1f2744;
    --soft:#565c74;--coral:#f55f4a;--coral-deep:#cf3f33;--coral-text:#c53a2f;--coral-wash:#fde7e2;--sea:#0b7f9e;
    --sun-wash:#fdf0cf;--sun-text:#8a5a00;--sea-wash:#dff1f6;--berry-wash:#fbe3e6;--berry:#b3203c;
    --sky-1:#8cc9ec;--sky-2:#fdeccb;--disc:#ffe27a;--water-1:#4aa3c7;--water-2:#2a7fa8;--steel:#5f7390;--hut:#f3eadb;
    --window:#5a83a5;--boards:#b98f66;--veil:rgba(251,243,230,.82);--stars:0}
  @media (prefers-color-scheme:dark){:root{color-scheme:dark;--ground:#12132a;--paper:#1f2142;--mist:#2a2c52;
    --line:#3b3e68;--ink:#f7f3ea;--soft:#c5c8dc;--coral-text:#ff9a86;--coral-wash:#4b2028;--sea:#7fd0e6;
    --sun-wash:#463611;--sun-text:#ffd27a;--sea-wash:#173c4d;--berry-wash:#4a1c2b;--berry:#ff9aa9;
    --sky-1:#0f0f2e;--sky-2:#6b2f63;--disc:#f4eccd;--water-1:#1d2a57;--water-2:#10142f;--steel:#141430;--hut:#141430;
    --window:#f3b64a;--boards:#5d4632;--veil:rgba(18,19,42,.72);--stars:1}}
  *{box-sizing:border-box}
  body{margin:0;font:16px/1.6 Inter,ui-sans-serif,system-ui,-apple-system,"Segoe UI",sans-serif;
       background:var(--ground);color:var(--ink);-webkit-font-smoothing:antialiased}
  .wrap{max-width:70rem;margin:0 auto;padding:1rem 1rem 3rem}
  .bar{display:flex;align-items:center;justify-content:space-between;gap:1rem;padding:.25rem .25rem 1rem}
  .mark{display:inline-flex;align-items:center;gap:.6rem;font-weight:900;letter-spacing:-.02em;
        font-size:1.2rem;color:var(--ink);text-decoration:none;white-space:nowrap}
  .mark svg{flex:none;width:32px;height:32px;border-radius:8px}
  .bar nav{display:flex;gap:.35rem}
  .bar nav a{padding:.45rem .8rem;border-radius:.75rem;font-size:.9rem;font-weight:700;color:var(--soft);text-decoration:none;white-space:nowrap}
  .bar nav a:hover{background:var(--mist);color:var(--ink)}

  .hero{position:relative;overflow:hidden;border:2px solid var(--line);border-radius:1.5rem;
        padding:2.25rem 2rem 6.5rem;box-shadow:0 14px 34px -22px rgba(0,0,0,.55)}
  .hero .pier{position:absolute;inset:0;width:100%;height:100%}
  .hero::after{content:"";position:absolute;inset:0;background:linear-gradient(90deg,var(--veil),var(--veil) 35%,transparent 75%)}
  .hero>div{position:relative;z-index:1;max-width:38rem}
  h1{font-size:clamp(2rem,5vw,3.2rem);line-height:1.05;letter-spacing:-.03em;margin:0;font-weight:900}
  .hero p{margin:.8rem 0 0;font-weight:500;color:var(--ink);font-size:1.05rem}
  .go{display:flex;flex-wrap:wrap;gap:.75rem;align-items:center;margin-top:1.3rem}
  .btn{display:inline-block;background:var(--coral);color:#fff;text-decoration:none;font-weight:800;
       padding:.75rem 1.4rem;border-radius:.8rem;border-bottom:4px solid var(--coral-deep)}
  .btn:hover{background:var(--coral-deep)}
  .btn.plain{background:var(--paper);color:var(--ink);border:2px solid var(--line);font-weight:700;padding:.7rem 1.3rem}
  .btn.plain:hover{border-color:var(--soft)}

  h2{font-size:1.35rem;line-height:1.2;letter-spacing:-.02em;margin:2.25rem 0 .9rem;font-weight:900}
  p{margin:0 0 1rem;color:var(--soft)}
  strong{color:var(--ink)}
  a{color:var(--sea)}
  .cards{display:grid;gap:1rem;grid-template-columns:repeat(auto-fit,minmax(min(100%,18rem),1fr));margin-top:1.25rem}
  .card{border:2px solid var(--line);border-radius:1.1rem;padding:1.25rem;background:var(--paper)}
  .card h3{margin:0 0 .35rem;font-size:1.05rem;font-weight:900;line-height:1.3}
  .card p{margin:0;font-size:.93rem}
  .n{width:2.3rem;height:2.3rem;border-radius:.75rem;display:grid;place-items:center;margin-bottom:.8rem;
     font-weight:900;background:var(--coral-wash);color:var(--coral-text)}
  .hard{border-color:var(--berry)}
  .hard .n{background:var(--berry-wash);color:var(--berry)}
  footer{margin-top:2.5rem;padding-top:1.1rem;border-top:2px solid var(--line);font-size:.85rem;color:var(--soft)}

  /* ---- status screens ---- */
  .status{min-height:100vh;display:grid;place-items:center;padding:1.25rem}
  .panel{max-width:34rem;width:100%;text-align:center;background:var(--paper);overflow:hidden;
         border:2px solid var(--line);border-radius:1.5rem;box-shadow:0 18px 44px -26px rgba(0,0,0,.6)}
  .panel .pier{display:block;width:100%;height:8.5rem;border-bottom:2px solid var(--line)}
  .inside{padding:0 1.75rem 2rem}
  .glyph{width:4.5rem;height:4.5rem;margin:-2.25rem auto 1rem;border-radius:1.2rem;position:relative;
         display:grid;place-items:center;border:4px solid var(--paper)}
  .glyph svg{width:2.1rem;height:2.1rem}
  .panel h1{font-size:1.7rem;margin:0 0 .6rem}
  .panel p{font-size:.98rem;margin:0 0 .8rem}
  .panel .btn{margin-top:.6rem}
  .panel .meta{margin:1.1rem 0 0;font-size:.84rem}
  .amber .glyph{background:var(--sun-wash);color:var(--sun-text)}
  .rose  .glyph{background:var(--berry-wash);color:var(--berry)}
  .sea   .glyph{background:var(--sea-wash);color:var(--sea)}
  @media (max-width:40rem){.hero{padding:1.6rem 1.25rem 7.5rem}
    .hero::after{background:linear-gradient(var(--veil) 55%,transparent 85%)}
    .bar{padding-inline:0;gap:.25rem}.mark{font-size:1rem;gap:.45rem}.mark svg{width:28px;height:28px}
    .bar nav{gap:0}.bar nav a{padding:.4rem .5rem;font-size:.85rem}}
`;

/** The same pier as on the casino's own pages, standing still. Its colours come from the style. */
const PIER = (() => {
  const wheel = Array.from({ length: 12 }, (_, n) => {
    const angle = (n / 12) * Math.PI * 2;
    const x = (640 + Math.cos(angle) * 78).toFixed(1);
    const y = (150 + Math.sin(angle) * 78).toFixed(1);
    return `<path d="M640 150 ${x} ${y}"/><circle cx="${x}" cy="${y}" r="5" fill="${n % 2 ? "#ffc84a" : "#f55f4a"}" stroke="none"/>`;
  }).join("");
  const tent = (x, size, colour) => {
    const top = 252 - size * 1.25;
    const stripes = Array.from({ length: 6 }, (_, n) => {
      const from = x - size + (n * size) / 3;
      return `<path d="M${x} ${top} ${from.toFixed(1)} ${252 - size * 0.62} ${(from + size / 3).toFixed(1)} ${252 - size * 0.62}Z" fill="${n % 2 ? "#fff6e6" : colour}"/>`;
    }).join("");
    return `<rect x="${x - size * 0.72}" y="${252 - size * 0.62}" width="${size * 1.44}" height="${size * 0.62}" fill="var(--hut)"/>
<rect x="${x - size * 0.28}" y="${252 - size * 0.42}" width="${size * 0.56}" height="${size * 0.42}" fill="var(--window)"/>${stripes}`;
  };
  const stars = Array.from({ length: 46 }, (_, n) =>
    `<circle cx="${(n * n * 137 + n * 61) % 1000}" cy="${(n * n * 29 + n * 47) % 170}" r="${1 + (n % 3) * 0.4}"/>`,
  ).join("");
  const posts = Array.from({ length: 17 }, (_, n) => `<path d="M${n * 62 + 4} 262V320"/>`).join("");
  return `<svg class="pier" viewBox="0 0 1000 320" preserveAspectRatio="xMidYMax slice" aria-hidden="true">
<defs><linearGradient id="sky" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="var(--sky-1)"/><stop offset="1" stop-color="var(--sky-2)"/></linearGradient>
<linearGradient id="water" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="var(--water-1)"/><stop offset="1" stop-color="var(--water-2)"/></linearGradient></defs>
<rect width="1000" height="320" fill="url(#sky)"/>
<g fill="#fff" style="opacity:var(--stars)">${stars}</g>
<circle cx="850" cy="72" r="58" fill="var(--disc)" opacity=".22"/><circle cx="850" cy="72" r="28" fill="var(--disc)"/>
<g stroke="var(--steel)" stroke-width="3" fill="none"><circle cx="640" cy="150" r="78"/>${wheel}<path d="M640 150 602 252M640 150 678 252" stroke-width="6"/></g>
${tent(455, 40, "#f55f4a")}${tent(530, 30, "#2a93b5")}${tent(765, 32, "#2a93b5")}${tent(850, 46, "#f55f4a")}
<rect y="260" width="1000" height="60" fill="url(#water)"/><g stroke="var(--steel)" stroke-width="5" opacity=".55">${posts}</g>
<rect y="251" width="1000" height="11" fill="var(--boards)"/></svg>`;
})();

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
<header class="bar"><a class="mark" href="/">${MARK_SVG} Boardwalk Browser</a>
<nav><a href="/rules">House rules</a><a href="${CASINO}/browser">Casino</a></nav></header>
${body}
<footer>A <a href="${MAKER.url}">${MAKER.name}</a> project. Play money only.</footer>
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
  ${PIER}
  <div class="inside">
  <div class="glyph">${GLYPHS[glyph]}</div>
  <h1>${heading}</h1>
  ${lines.map((line) => `<p>${line}</p>`).join("\n  ")}
  ${action ? `<a class="btn" href="${action.href}">${action.label}</a>` : ""}
  ${meta ? `<p class="meta">${meta}</p>` : ""}
</div></div></div>`;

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
      "It timed out, you closed it, or you got a newer link. <strong>A new link always " +
        "replaces the old one.</strong>",
      "Unless you turned that off, your browser was saved and comes back as you left it.",
    ],
    action: { href: `${CASINO}/browser`, label: "Get a new link" },
    meta: "Lost your link? Get a new one there. If the browser is still open, it costs nothing.",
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
      `The browser costs <strong>${TOKENS_PER_MINUTE} tokens a minute</strong>, and your balance ` +
        "couldn't pay for the next one, so it closed itself.",
      "<strong>You don't owe anything.</strong>",
    ],
    action: { href: `${CASINO}/rewards`, label: "Get more tokens" },
    meta: "It costs tokens for as long as it's open, so close it when you're done.",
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
  const safe = (text) =>
    String(text)
      .slice(0, 120)
      .replace(/[<>&"']/g, (character) => `&#${character.charCodeAt(0)};`);

  return statusPage({
    title: "Search blocked — Boardwalk Browser",
    glyph: "shield",
    tone: "rose",
    heading: "That search is blocked",
    lines: [
      `You searched for <strong>${safe(term)}</strong>.`,
      `It was refused: <strong>${safe(reason)}</strong>.`,
      "Every search here is logged with your name, and the staff can read it. This one too.",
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
      title: "Every search is logged",
      body: "What you type into the search box is stored with your name, and the staff can read it.",
    },
    {
      title: "Some searches are blocked",
      body: "A few kinds aren't allowed. You'll see a page that says so and why, and those are logged too.",
    },
    {
      title: "Every site you visit is logged",
      body: "By its name, like example.com. Not which page you were on, or what you did there.",
    },
    {
      title: "Nobody reads the pages",
      body:
        "What you type into a site goes to that site without being opened here. That includes your " +
        "messages and your passwords.",
    },
    {
      title: `It costs ${TOKENS_PER_MINUTE} tokens a minute`,
      body:
        "Also while you're not looking at it, so close it when you're done. When your tokens run " +
        "out it closes, and you never owe anything.",
    },
    {
      title: "Your link is a password",
      body: "Anyone who has it can use your browser. Don't share it. A new link replaces the old one.",
    },
    {
      title: "Your browser is saved",
      body:
        "Logins, history, bookmarks and tabs come back at your next visit, for 30 days. They're " +
        "encrypted, but they are on the casino's server, so don't use it for your bank. You can turn " +
        "this off or clear it on the casino's Browser page.",
    },
    {
      title: "Some things are off",
      body: "Downloads, camera, microphone and printing, and everything on the casino's own network.",
    },
    {
      hard: true,
      title: "Illegal material ends your account",
      body:
        "Looking for material involving children, or for ways to hurt people, is blocked and logged, " +
        "and your account is closed without a warning.",
    },
  ];

  const list = rules
    .map(
      (rule, index) => `<div class="card${rule.hard ? " hard" : ""}">
  <div class="n">${index + 1}</div><h3>${rule.title}</h3><p>${rule.body}</p>
</div>`,
    )
    .join("\n");

  return shell(
    "House rules — Boardwalk Browser",
    `<section class="hero">${PIER}<div><h1>House rules</h1>
<p>This browser runs on the casino's machine, not yours. Here's what is logged, what isn't, and what
it costs.</p></div></section>
<div class="cards">${list}</div>`,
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
    `<section class="hero">${PIER}<div><h1>A browser that isn't on your computer.</h1>
<p>A real Chromium on the casino's machine. Use it from any device, and find it back as you left it.
${TOKENS_PER_MINUTE} tokens a minute, and those are free.</p>
<div class="go"><a class="btn" href="${CASINO}/browser">Open my browser</a>
<a class="btn plain" href="/rules">House rules</a></div></div></section>

<div class="cards">
  <div class="card"><h3>Yours alone</h3>
    <p>Your own browser at your own private link. Your logins, history and tabs are saved, encrypted,
    for 30 days, and you can turn that off or clear it.</p></div>
  <div class="card"><h3>Paid by the minute</h3>
    <p>With the same free tokens as the games. When they run out it closes, and you never owe
    anything.</p></div>
  <div class="card"><h3>Sealed off</h3>
    <p>It can't reach the casino's own network. Downloads, camera, microphone and printing are
    off.</p></div>
</div>

<h2>What is logged</h2>
<div class="cards">
  <div class="card"><h3>Your searches, and the sites you visit</h3>
    <p>With your name, and the staff can read them. A few kinds of searches are blocked. Of a site it's
    only the name, like example.com.</p></div>
  <div class="card"><h3>Not what's on the pages</h3>
    <p>What you type into a site goes to that site without being opened here. It's still somebody
    else's computer, though, so don't use it for your bank.</p></div>
</div>`,
  );
}
