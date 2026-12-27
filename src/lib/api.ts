/**
 * Talks to the home server. Every request goes to this site's own address; the Worker in
 * web/worker passes /api on through OSapi.
 */

export class ApiFailure extends Error {
  constructor(
    message: string,
    readonly status: number,
    /** The home server couldn't be reached at all. */
    readonly offline = false,
  ) {
    super(message);
    this.name = "ApiFailure";
  }
}

const OFFLINE = "The casino is offline right now. Try again in a few minutes.";

/** What OSapi answers for itself, in words a player can use. */
const GATEWAY_ERRORS: Record<string, string> = {
  home_offline: OFFLINE,
  home_auth_failed: OFFLINE,
  home_part_missing: OFFLINE,
  home_secret_wrong: OFFLINE,
  home_not_allowed: OFFLINE,
  backend_offline: OFFLINE,
  gateway_misconfigured: OFFLINE,
  access_check_failed: OFFLINE,
  access_denied: OFFLINE,
};

export async function api<T>(
  path: string,
  options: { method?: string; body?: unknown } = {},
): Promise<T> {
  const { body } = options;
  const form = body instanceof FormData;

  let response: Response;
  try {
    response = await fetch(path, {
      method: options.method ?? (body === undefined ? "GET" : "POST"),
      headers: body === undefined || form ? undefined : { "Content-Type": "application/json" },
      body: body === undefined ? undefined : form ? body : JSON.stringify(body),
    });
  } catch {
    throw new ApiFailure("Lost connection. Check your internet and try again.", 0, true);
  }

  const data = await response.json().catch(() => null);
  if (response.ok) return data as T;

  const error = typeof data?.error === "string" ? data.error : "";
  if (error in GATEWAY_ERRORS || (data === null && response.status >= 500)) {
    throw new ApiFailure(GATEWAY_ERRORS[error] ?? OFFLINE, response.status, true);
  }
  throw new ApiFailure(error || "Something went wrong.", response.status);
}

export const messageOf = (error: unknown) =>
  error instanceof ApiFailure ? error.message : "Something went wrong. Try again.";
