import { route } from "@/app/api/_lib";
import { destroySession } from "@/server/auth";

export const dynamic = "force-dynamic";

export const POST = route(async () => {
  await destroySession();
  return { next: "/" };
});
