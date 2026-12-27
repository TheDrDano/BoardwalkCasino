import { readAvatar } from "@/server/avatars";

/**
 * Serves an uploaded profile picture.
 *
 * PUBLIC BY DESIGN: avatars appear in chat, on the leaderboards and at every
 * poker seat, so they are seen by people who are not the owner. There is
 * nothing to authorise — the key is unguessable and the content is a picture
 * the player chose to display next to their name.
 *
 * The headers are the interesting part, and each one is load-bearing.
 */
export async function GET(_request: Request, context: { params: Promise<{ key: string }> }) {
  const { key } = await context.params;

  const file = await readAvatar(key);
  // A missing file 404s rather than erroring. The UI falls back to the
  // generated avatar, which every player has regardless.
  if (!file) return new Response("Not found", { status: 404 });

  return new Response(new Uint8Array(file.bytes), {
    headers: {
      // Derived from the file's MAGIC BYTES, never from what was uploaded or
      // from the extension. See src/server/avatars.ts.
      "Content-Type": file.mime,

      // Belt and braces with that: even given a correct Content-Type, sniffing
      // is what turns a crafted file into a different content type in the
      // browser. This is the header that stops it.
      "X-Content-Type-Options": "nosniff",

      // `inline`, not `attachment`.
      //
      // `attachment` is the stronger anti-XSS posture and it is not needed
      // here, because the actual protection is upstream: SVG is refused
      // outright, the type is proven from magic bytes, and `nosniff` stops the
      // browser second-guessing it. There is no executable content left to
      // guard against.
      //
      // What `attachment` would risk is real: its behaviour for subresources is
      // less uniform across browsers than its behaviour for navigations, and
      // the failure mode is every avatar on the site silently not rendering.
      // Taking that risk to defend against a file type we do not accept is a
      // bad trade. This is the configuration every large site serving user
      // avatars uses.
      "Content-Disposition": "inline",

      // A defence-in-depth CSP for the response itself, so even if the type
      // checks were somehow bypassed there is no script or plugin execution
      // context to land in.
      "Content-Security-Policy": "default-src 'none'; img-src 'self'; sandbox",

      // The filename contains a hash of the contents, so a given URL can never
      // mean a different image. Changing the picture changes the key, which
      // changes the URL.
      "Cache-Control": "public, max-age=31536000, immutable",
    },
  });
}
