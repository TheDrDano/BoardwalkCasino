import "server-only";

import { createHash, randomBytes } from "node:crypto";
import { mkdir, readFile, unlink, writeFile } from "node:fs/promises";
import path from "node:path";

/**
 * Uploaded profile pictures.
 *
 * ============================================================================
 * THE FILE TYPE COMES FROM THE BYTES, NEVER FROM THE CLIENT.
 * ============================================================================
 *
 * `file.type` and the filename extension are both attacker-controlled. A file
 * announced as `image/png` can be anything at all, and if it is then served
 * back with that Content-Type the browser will happily execute whatever it
 * actually is. Every accepted format below is identified by its magic bytes,
 * and the Content-Type we serve is derived from THAT — not from what was
 * claimed. (Anchory has an integration test asserting exactly this rule; it is
 * the same rule.)
 *
 * ============================================================================
 * SVG IS NOT AN ACCEPTED FORMAT, AND THAT IS DELIBERATE.
 * ============================================================================
 *
 * SVG is a document, not an image: it can carry <script>, external references
 * and CSS. Serving a user-supplied SVG from our own origin is stored XSS with
 * extra steps. Raster only.
 */

/** Where the files live. A named volume in the container; see docker-compose.yml. */
const DIR = process.env.AVATAR_DIR ?? "/var/boardwalk/avatars";

/** 2MB. Generous for a picture displayed at 34px, small enough to be cheap. */
export const MAX_BYTES = 2 * 1024 * 1024;

/**
 * The absolute ceiling on decoded dimensions.
 *
 * A 2MB PNG can describe a 20,000 x 20,000 image — highly compressible, and a
 * decompression bomb for whatever tries to render it. We never decode it, so
 * this protects the VIEWER's browser rather than our server, which is reason
 * enough.
 */
const MAX_DIMENSION = 4096;

type Format = { ext: string; mime: string };

/**
 * Sniffs the format from the leading bytes.
 *
 * Returns null for anything unrecognised, which the caller turns into a
 * rejection — an allowlist, so a format nobody has thought about cannot arrive
 * by default.
 */
function sniff(bytes: Uint8Array): Format | null {
  const is = (offset: number, ...signature: number[]) =>
    signature.every((byte, index) => bytes[offset + index] === byte);

  // PNG: 89 50 4E 47 0D 0A 1A 0A
  if (is(0, 0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a)) {
    return { ext: "png", mime: "image/png" };
  }
  // JPEG: FF D8 FF
  if (is(0, 0xff, 0xd8, 0xff)) return { ext: "jpg", mime: "image/jpeg" };

  // GIF87a / GIF89a
  if (is(0, 0x47, 0x49, 0x46, 0x38)) return { ext: "gif", mime: "image/gif" };

  // WebP: "RIFF" .... "WEBP"
  if (is(0, 0x52, 0x49, 0x46, 0x46) && is(8, 0x57, 0x45, 0x42, 0x50)) {
    return { ext: "webp", mime: "image/webp" };
  }

  return null;
}

/**
 * Reads pixel dimensions from the header, without decoding the image.
 *
 * Returns null when the format's header cannot be parsed, which the caller
 * treats as "unknown, allow" rather than a rejection — a valid image we cannot
 * measure should not be refused, and the size cap still applies.
 */
function dimensions(bytes: Uint8Array, format: Format): { width: number; height: number } | null {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);

  try {
    if (format.ext === "png") {
      // IHDR is always the first chunk: width and height at bytes 16 and 20.
      return { width: view.getUint32(16), height: view.getUint32(20) };
    }

    if (format.ext === "gif") {
      // Little-endian, at bytes 6 and 8.
      return { width: view.getUint16(6, true), height: view.getUint16(8, true) };
    }

    if (format.ext === "jpg") {
      // Walk the marker segments to the first Start-Of-Frame.
      let offset = 2;
      while (offset < bytes.length - 9) {
        if (bytes[offset] !== 0xff) return null;
        const marker = bytes[offset + 1];
        const length = view.getUint16(offset + 2);

        // SOF0..SOF15, excluding the non-frame markers DHT/JPG/DAC.
        if (marker >= 0xc0 && marker <= 0xcf && marker !== 0xc4 && marker !== 0xc8 && marker !== 0xcc) {
          return { height: view.getUint16(offset + 5), width: view.getUint16(offset + 7) };
        }
        offset += 2 + length;
      }
      return null;
    }
  } catch {
    return null;
  }

  return null;
}

export type StoreResult =
  | { ok: true; key: string }
  | { ok: false; error: string };

/**
 * Validates and stores an upload, returning the key to put on the user row.
 */
export async function storeAvatar(file: File): Promise<StoreResult> {
  if (file.size === 0) return { ok: false, error: "That file is empty." };
  if (file.size > MAX_BYTES) {
    return { ok: false, error: `Images must be under ${MAX_BYTES / 1024 / 1024}MB.` };
  }

  const bytes = new Uint8Array(await file.arrayBuffer());

  // Re-check the real length. `file.size` is a claim from the client too.
  if (bytes.byteLength > MAX_BYTES) {
    return { ok: false, error: `Images must be under ${MAX_BYTES / 1024 / 1024}MB.` };
  }

  const format = sniff(bytes);
  if (!format) {
    return { ok: false, error: "That is not a PNG, JPEG, GIF or WebP image." };
  }

  const size = dimensions(bytes, format);
  if (size && (size.width > MAX_DIMENSION || size.height > MAX_DIMENSION)) {
    return {
      ok: false,
      error: `Images must be at most ${MAX_DIMENSION}x${MAX_DIMENSION} pixels.`,
    };
  }

  // Content-addressed, plus random bytes.
  //
  // The hash alone would deduplicate identical uploads — and would also mean
  // two players who upload the same picture share a file, so one of them
  // deleting their avatar breaks the other's. The random suffix keeps them
  // independent. The hash is still useful: the name changes whenever the
  // content does, so the served URL can be cached forever.
  const digest = createHash("sha256").update(bytes).digest("hex").slice(0, 24);
  const key = `${digest}${randomBytes(6).toString("hex")}.${format.ext}`;

  await mkdir(DIR, { recursive: true });
  await writeFile(path.join(DIR, key), bytes);

  return { ok: true, key };
}

/** The stored bytes and their true Content-Type, or null if the file is gone. */
export async function readAvatar(key: string): Promise<{ bytes: Buffer; mime: string } | null> {
  // PATH TRAVERSAL GUARD. `key` reaches this from a URL segment, so a value
  // like `../../etc/passwd` must not resolve outside DIR. Validating the shape
  // is stricter and easier to audit than normalising the path afterwards.
  if (!/^[a-f0-9]{36}\.(png|jpg|gif|webp)$/.test(key)) return null;

  const mime =
    key.endsWith(".png")
      ? "image/png"
      : key.endsWith(".jpg")
        ? "image/jpeg"
        : key.endsWith(".gif")
          ? "image/gif"
          : "image/webp";

  try {
    return { bytes: await readFile(path.join(DIR, key)), mime };
  } catch {
    // A missing file is not an error worth raising: the caller falls back to the
    // generated avatar, which is what every player has anyway.
    return null;
  }
}

/** Best-effort cleanup when a player replaces or removes their picture. */
export async function deleteAvatar(key: string | null): Promise<void> {
  if (!key || !/^[a-f0-9]{36}\.(png|jpg|gif|webp)$/.test(key)) return;
  try {
    await unlink(path.join(DIR, key));
  } catch {
    // Already gone, or never written. Either way the row no longer points at
    // it, which is the part that matters.
  }
}
