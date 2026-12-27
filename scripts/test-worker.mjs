/** What the Worker in front of the casino lets through, above all to the operator panel. */
import assert from "node:assert/strict";

import worker from "../web/worker/index.mjs";

const SITE = "https://casino.test";
const env = {
  GATEWAY_URL: "https://api.test/api/services/casino",
  OSAPI_KEY: "the-key",
  MANAGE_TEAM: "team",
  MANAGE_AUD: "aud-of-the-panel",
};

const rsa = { name: "RSASSA-PKCS1-v1_5", modulusLength: 2048, publicExponent: new Uint8Array([1, 0, 1]), hash: "SHA-256" };
const real = await crypto.subtle.generateKey(rsa, true, ["sign", "verify"]);
const fake = await crypto.subtle.generateKey(rsa, true, ["sign", "verify"]);
const jwk = { ...(await crypto.subtle.exportKey("jwk", real.publicKey)), kid: "1" };

const part = (value) => Buffer.from(JSON.stringify(value)).toString("base64url");
async function pass(changes = {}, { key = real, alg = "RS256" } = {}) {
  const claims = { iss: "https://team.cloudflareaccess.com", aud: [env.MANAGE_AUD], exp: Date.now() / 1000 + 600, ...changes };
  const signed = `${part({ alg, kid: "1" })}.${part(claims)}`;
  const signature = await crypto.subtle.sign(rsa.name, key.privateKey, Buffer.from(signed));
  return `${signed}.${Buffer.from(signature).toString("base64url")}`;
}

/** The last call that went home, or null. */
let home = null;
let answer = () => new Response("from home");
globalThis.fetch = async (url, init) => {
  if (String(url) === "https://team.cloudflareaccess.com/cdn-cgi/access/certs") return Response.json({ keys: [jwk] });
  home = { url: String(url), headers: new Headers(init.headers) };
  return answer();
};
console.error = () => {};

async function ask(path, { method = "GET", headers = {}, token, settings = env } = {}) {
  home = null;
  if (token) headers = { ...headers, "cf-access-jwt-assertion": token };
  return worker.fetch(new Request(SITE + path, { method, headers }), settings);
}

// --- with Cloudflare Access set up, the panel is closed without a login from it
const refused = async (why, options) => {
  assert.equal((await ask("/manage/users", options)).status, 403, why);
  assert.equal(home, null, `${why}: must not reach home`);
};
await refused("no login");
await refused("not a token", { token: "a.b.c" });
await refused("signed by someone else", { token: await pass({}, { key: fake }) });
await refused("no signature", { token: await pass({}, { alg: "none" }) });
await refused("another application", { token: await pass({ aud: ["other"] }) });
await refused("another team", { token: await pass({ iss: "https://other.cloudflareaccess.com" }) });
await refused("expired", { token: await pass({ exp: Date.now() / 1000 - 3_600 }) });
await refused("half set up", { token: await pass(), settings: { ...env, MANAGE_AUD: undefined } });
assert.equal((await ask("/manage")).status, 403);

// --- without it, the panel's own sign-in at home decides
const { MANAGE_TEAM, MANAGE_AUD, ...plain } = env;
assert.equal((await ask("/manage/users", { settings: plain })).status, 200);
assert.equal(home.url, "https://api.test/api/services/casino/manage/users");
assert.equal((await ask("/manage", { method: "POST", settings: plain })).status, 403, "still only from this site");

// --- with a login from Access it opens too
const token = await pass();
const page = await ask("/manage/users?q=amy", { token, headers: { referer: SITE } });
assert.equal(page.status, 200);
assert.equal(page.headers.get("x-frame-options"), "DENY");
assert.equal(home.url, "https://api.test/api/services/casino/manage/users?q=amy");

// --- its redirects stay on this address
for (const [from, to] of [
  ["https://api.test/manage/login", "/manage/login"],
  ["/manage?a=1", "/manage?a=1"],
  ["https://elsewhere.test/x", "https://elsewhere.test/x"],
]) {
  answer = () => new Response(null, { status: 307, headers: { location: from } });
  assert.equal((await ask("/manage", { token })).headers.get("location"), to);
}
answer = () => new Response("from home");

// --- changes only from this site, also in the panel
for (const path of ["/api/play/dice", "/manage"]) {
  assert.equal((await ask(path, { method: "POST", token })).status, 403, "no origin");
  assert.equal((await ask(path, { method: "POST", token, headers: { origin: "https://evil.test" } })).status, 403);
  assert.equal(home, null);
  assert.equal((await ask(path, { method: "POST", token, headers: { origin: SITE } })).status, 200);
}
assert.equal(home.headers.get("origin"), null);

// --- players need no login from Access, and can't pretend to be someone else
await ask("/api/session", { headers: { "x-casino-client-ip": "6.6.6.6", "cf-connecting-ip": "1.2.3.4", "x-osapi-key": "mine" } });
assert.equal(home.headers.get("x-casino-client-ip"), "1.2.3.4");
assert.equal(home.headers.get("x-osapi-key"), "the-key");
assert.equal((await ask("/ws")).status, 404, "only as a live connection");

console.log("PASS: the Worker lets the right calls through");
