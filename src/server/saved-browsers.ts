import "server-only";

import { createCipheriv, createDecipheriv, hkdfSync, randomBytes, randomUUID } from "node:crypto";
import { createReadStream, createWriteStream } from "node:fs";
import { mkdir, open, readdir, rename, rm, stat } from "node:fs/promises";
import path from "node:path";
import { Readable, Transform } from "node:stream";
import { pipeline } from "node:stream/promises";

import { and, eq, isNotNull, lt, sql } from "drizzle-orm";

import { db } from "@/db";
import { savedBrowsers } from "@/db/schema";
import { SAVED_DAYS } from "@shared/browser-policy.mjs";

/**
 * Players' browsers, kept for their next visit.
 *
 * It's one file per player: the part of Chromium's profile that matters, packed by the browser's
 * container (browser/services/browser-agent). It has their logins in it, so it's encrypted with a
 * key of its own per player. That protects a copy of the volume or a backup. It doesn't protect
 * against whoever runs this server, and the site says so.
 *
 * The file is: 12 bytes of nonce, the encrypted archive, and 16 bytes that prove it's untouched.
 */

const DIR = process.env.SAVED_BROWSERS_DIR ?? "/var/boardwalk/browsers";
const MAX_BYTES = Number(process.env.CASINO_SAVED_BROWSER_MB || 100) * 1024 * 1024;
const NONCE = 12;
const TAG = 16;

const fileOf = (userId: string) => path.join(DIR, `${userId}.bin`);

/** With another CASINO_BROWSER_TOKEN, older files can't be read anymore and count as gone. */
function keyFor(userId: string) {
  const secret = process.env.CASINO_BROWSER_TOKEN;
  if (!secret) throw new Error("CASINO_BROWSER_TOKEN is not set");
  return Buffer.from(hkdfSync("sha256", secret, userId, "boardwalk saved browser", 32));
}

export class TooLarge extends Error {}

/** Replaces what was saved before, but only once all of the new one is there. */
export async function saveBrowser(userId: string, archive: Readable) {
  await mkdir(DIR, { recursive: true });
  // Two at once can't happen for one player, but a name of its own costs nothing.
  const temporary = path.join(DIR, `${randomUUID()}.part`);
  try {
    let bytes = 0;
    const count = new Transform({
      transform(chunk: Buffer, _, done) {
        bytes += chunk.length;
        done(bytes > MAX_BYTES ? new TooLarge() : null, chunk);
      },
    });
    const nonce = randomBytes(NONCE);
    const cipher = createCipheriv("aes-256-gcm", keyFor(userId), nonce);
    const seal = new Transform({
      construct(done) {
        this.push(nonce);
        done();
      },
      transform(chunk: Buffer, _, done) {
        done(null, cipher.update(chunk));
      },
      flush(done) {
        this.push(cipher.final());
        done(null, cipher.getAuthTag());
      },
    });
    await pipeline(archive, count, seal, createWriteStream(temporary, { mode: 0o600 }));
    if (bytes === 0) throw new Error("an empty archive");

    await rename(temporary, fileOf(userId));
    const saved = { savedAt: new Date(), bytes };
    await db
      .insert(savedBrowsers)
      .values({ userId, ...saved })
      .onConflictDoUpdate({ target: savedBrowsers.userId, set: saved });
  } finally {
    await rm(temporary, { force: true });
  }
}

/**
 * The archive, or null when there is none.
 *
 * Whether it's untouched is only known at the end. If it isn't, the stream breaks off, and the
 * container throws away what it got.
 */
export async function loadBrowser(userId: string): Promise<{ stream: Readable; bytes: number } | null> {
  const [row] = await db.select().from(savedBrowsers).where(eq(savedBrowsers.userId, userId)).limit(1);
  if (!row?.keep || !row.savedAt) return null;

  const name = fileOf(userId);
  const size = (await stat(name).catch(() => null))?.size ?? 0;
  const bytes = size - NONCE - TAG;
  if (bytes <= 0) return null;

  const nonce = Buffer.alloc(NONCE);
  const tag = Buffer.alloc(TAG);
  const file = await open(name);
  try {
    await file.read(nonce, 0, NONCE, 0);
    await file.read(tag, 0, TAG, size - TAG);
  } finally {
    await file.close();
  }
  const decipher = createDecipheriv("aes-256-gcm", keyFor(userId), nonce);
  decipher.setAuthTag(tag);

  const source = createReadStream(name, { start: NONCE, end: size - TAG - 1 });
  source.on("error", (error) => decipher.destroy(error));
  return { stream: source.pipe(decipher), bytes };
}

/** What the player sees about it. */
export async function savedBrowserOf(userId: string) {
  const [row] = await db.select().from(savedBrowsers).where(eq(savedBrowsers.userId, userId)).limit(1);
  return { keep: row?.keep ?? true, savedAt: row?.savedAt ?? null, bytes: row?.bytes ?? 0 };
}

export async function setKeepBrowser(userId: string, keep: boolean) {
  await db
    .insert(savedBrowsers)
    .values({ userId, keep })
    .onConflictDoUpdate({ target: savedBrowsers.userId, set: { keep } });
}

export async function clearSavedBrowser(userId: string) {
  await rm(fileOf(userId), { force: true });
  await db.update(savedBrowsers).set({ savedAt: null, bytes: 0 }).where(eq(savedBrowsers.userId, userId));
}

const HOUR = 3_600_000;
let sweptAt = 0;

/** Deletes what's too old, and files that belong to nobody anymore. At most once an hour. */
export async function sweepSavedBrowsers() {
  if (Date.now() - sweptAt < HOUR) return;
  sweptAt = Date.now();

  const old = await db
    .select({ userId: savedBrowsers.userId })
    .from(savedBrowsers)
    .where(and(isNotNull(savedBrowsers.savedAt), lt(savedBrowsers.savedAt, sql`now() - ${SAVED_DAYS} * interval '1 day'`)));
  for (const { userId } of old) await clearSavedBrowser(userId);

  const names = await readdir(DIR).catch(() => []);
  const rows = await db.select({ userId: savedBrowsers.userId }).from(savedBrowsers).where(isNotNull(savedBrowsers.savedAt));
  const known = new Set(rows.map((row) => `${row.userId}.bin`));
  for (const name of names) {
    if (known.has(name)) continue;
    // Not one that is being written right now.
    const age = Date.now() - ((await stat(path.join(DIR, name)).catch(() => null))?.mtimeMs ?? Date.now());
    if (age > HOUR) await rm(path.join(DIR, name), { force: true });
  }
  if (old.length > 0) console.log(`[browser] deleted ${old.length} saved browsers nobody came back for`);
}
