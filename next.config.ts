import type { NextConfig } from "next";

/**
 * Boardwalk runs on 3030 (web) and 3031 (realtime) across dev, container and
 * Caddy upstream.
 *
 * Port 3000 is OTM's and Anchory's, 3001 anchory-dash, 3005/3006 ShopSmallUS,
 * 3010 Eclipse, 3020 Charter, 4000/4001/4010 the three core APIs. Sharing one
 * would mean a local dev server and a running product stack cannot both be up.
 */
const PORT = 3030;

const nextConfig: NextConfig = {
  // Trimmed server bundle for the Docker image.
  output: "standalone",

  typedRoutes: false,

  // `shared/` lives OUTSIDE src/ because the realtime service imports the same
  // files by relative path. Next traces it fine, but the monorepo-ish root has
  // to be pinned or the standalone output guesses the workspace root and warns.
  outputFileTracingRoot: import.meta.dirname,

  experimental: {
    serverActions: {
      // Avatar uploads are capped at 2MB by src/server/avatars.ts. This has to
      // sit ABOVE that, because multipart encoding adds overhead and Next
      // rejects an over-limit action before our own validation ever runs — the
      // player would get an opaque failure instead of "images must be under
      // 2MB".
      bodySizeLimit: "4mb",

      // TLS terminates at Cloudflare and this origin is reached over plain HTTP
      // from Caddy, so the browser's Origin header disagrees with the host Next
      // thinks it is serving. Without this list every Server Action — placing a
      // bet, signing in, an admin adjustment — fails as "Invalid Server Actions
      // request", which appears in the server log and as nothing at all in the
      // UI. Caddy sets X-Forwarded-Proto: https for the matching scheme half.
      //
      // Serialized into .next/required-server-files.json at BUILD time in
      // standalone mode, so CASINO_ALLOWED_ORIGINS is a build argument.
      // Changing it needs `--build`, not a restart.
      allowedOrigins: [
        "casino.otmstudio.xyz",
        "m-casino.otmstudio.xyz",
        `localhost:${PORT}`,
        `127.0.0.1:${PORT}`,
        ...(process.env.CASINO_ALLOWED_ORIGINS ?? "")
          .split(",")
          .map((origin) => origin.trim())
          .filter(Boolean),
      ],
    },
  },

  // NOTE: no `env:` block. Declaring NEXT_PUBLIC_* there would inline the
  // build-time value into server code too, so the container's runtime value
  // would be silently ignored.
};

export default nextConfig;
