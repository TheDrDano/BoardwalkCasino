import path from "node:path";

import type { NextConfig } from "next";

const root = path.join(import.meta.dirname, "..");
const dev = process.env.NODE_ENV === "development";

/**
 * The public site: plain files, built once and served by Cloudflare.
 *
 * Nothing in here runs on a server. A page that needs data asks /api for it in the browser, and
 * the build fails if a page tries to do anything else.
 */
const nextConfig: NextConfig = {
  output: dev ? undefined : "export",
  // Don't let Next write notes for AI tools into the repo.
  agentRules: false,
  experimental: { agentUpgrade: false },
  outputFileTracingRoot: root,
  // Components, styles and shared rules live next to this folder, not in it.
  turbopack: { root },

  // `npm run dev:web` talks to the home server on this machine. On Cloudflare the Worker does
  // this instead.
  ...(dev && {
    rewrites: async () => [
      { source: "/api/:path*", destination: "http://localhost:3030/api/:path*" },
      { source: "/manage/:path*", destination: "http://localhost:3030/manage/:path*" },
      { source: "/ws", destination: "http://localhost:3031/ws" },
    ],
  }),
};

export default nextConfig;
