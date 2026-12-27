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

  /** The address players use, on Cloudflare. Google sends people back here. */
  appUrl: (process.env.CASINO_APP_URL ?? "http://localhost:8787").replace(/\/+$/, ""),

  /** Where rented browsers are served from. */
  browserUrl: (process.env.CASINO_BROWSER_URL ?? "https://b-casino.otmstudio.xyz").replace(/\/+$/, ""),

  /** Both or neither. Without them the Google button isn't shown. */
  google:
    process.env.GOOGLE_CLIENT_ID && process.env.GOOGLE_CLIENT_SECRET
      ? { clientId: process.env.GOOGLE_CLIENT_ID, clientSecret: process.env.GOOGLE_CLIENT_SECRET }
      : null,

  sessionCookieName: process.env.SESSION_COOKIE_NAME ?? "casino_session",
  sessionTtlDays: Number(process.env.SESSION_TTL_DAYS ?? 30),

  /** The hostname that serves the operator panel. See src/middleware.ts. */
  manageHost: process.env.CASINO_MANAGE_HOST ?? "m-casino.otmstudio.xyz",

  isProduction: process.env.NODE_ENV === "production",
} as const;
