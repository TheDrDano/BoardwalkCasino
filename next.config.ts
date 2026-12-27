import type { NextConfig } from "next";

/** The home server: the API behind OSapi, and the operator panel. The public site is in web/. */
const nextConfig: NextConfig = {
  // Only what the server needs, for the Docker image.
  output: "standalone",
  // The panel shares its address with the public site, which has a /_next of its own.
  assetPrefix: "/manage",
  outputFileTracingRoot: import.meta.dirname,
  // Don't let Next write notes for AI tools into the repo.
  agentRules: false,
  experimental: { agentUpgrade: false },
};

export default nextConfig;
