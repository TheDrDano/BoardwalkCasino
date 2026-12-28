import { readJson, route } from "@/app/api/_lib";
import { requireUser } from "@/server/auth";
import { clearSavedBrowser, setKeepBrowser } from "@/server/saved-browsers";

export const dynamic = "force-dynamic";

/** Whether to keep a player's browser for their next visit. */
export const PUT = route(async (request) => {
  const user = await requireUser();
  const { keep } = (await readJson(request)) as { keep?: unknown };
  await setKeepBrowser(user.id, keep === true);
  return { ok: true };
});

export const DELETE = route(async () => {
  const user = await requireUser();
  await clearSavedBrowser(user.id);
  return { ok: true };
});
