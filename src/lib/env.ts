import "server-only";

/**
 * Validated server environment.
 *
 * `server-only` makes importing this from a client component a build error,
 * which is what keeps the database URL out of the browser bundle.
 */

function required(name: string, fallback?: string): string {
  const value = process.env[name] ?? fallback;
  if (!value) {
    throw new Error(
      `Missing required environment variable ${name}. Copy .env.example to .env.local and fill it in.`,
    );
  }
  return value;
}

export const env = {
  databaseUrl: required("DATABASE_URL", "postgres://casino:casino@localhost:5434/casino"),

  appUrl: process.env.NEXT_PUBLIC_APP_URL ?? "http://localhost:3030",

  /**
   * Where the browser opens its WebSocket. Public by necessity — the client has
   * to know the address. Empty means "same origin, /ws", which is what the
   * Caddy deployment uses.
   */
  realtimeUrl: process.env.NEXT_PUBLIC_REALTIME_URL ?? "",

  sessionCookieName: process.env.SESSION_COOKIE_NAME ?? "casino_session",
  sessionTtlDays: Number(process.env.SESSION_TTL_DAYS ?? 30),

  /** The hostname that serves the operator panel. See src/middleware.ts. */
  manageHost: process.env.CASINO_MANAGE_HOST ?? "m-casino.otmstudio.xyz",

  isProduction: process.env.NODE_ENV === "production",
} as const;
