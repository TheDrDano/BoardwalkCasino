import { NextResponse } from "next/server";

export const dynamic = "force-dynamic";

const startedAt = Date.now();

/**
 * Container liveness.
 *
 * ============================================================================
 * TOUCHES NOTHING. NOT POSTGRES, NOT THE REALTIME SERVICE, NOTHING.
 * ============================================================================
 *
 * This is the endpoint the Docker healthcheck and the estate's status sampler
 * call, and the estate's rule (Docs/ARCHITECTURE.md, "Status and health") is to
 * probe liveness and never readiness.
 *
 * A probe that called the database would report the casino as DOWN whenever
 * Postgres was slow — which is a different outage with a different fix — and
 * Docker would then restart the container in the middle of someone else's
 * incident, at exactly the moment it was successfully carrying on without its
 * dependency. A service with an unreachable database is degraded, not dead.
 *
 * `/api/health/ready` is where dependencies get checked, and nothing restarts
 * anything based on it.
 */
export function GET() {
  return NextResponse.json(
    {
      status: "ok",
      service: "casino-www",
      version: process.env.APP_VERSION ?? "dev",
      uptimeSeconds: Math.floor((Date.now() - startedAt) / 1000),
      time: new Date().toISOString(),
    },
    { headers: { "Cache-Control": "no-store" } },
  );
}
