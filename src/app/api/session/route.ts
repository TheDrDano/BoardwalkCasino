import { route } from "@/app/api/_lib";
import { env } from "@/lib/env";
import { currentUser } from "@/server/auth";

export const dynamic = "force-dynamic";

/** Who is signed in. The first thing every page asks for. */
export const GET = route(async () => {
  const user = await currentUser();
  return {
    google: env.google !== null,
    user: user && {
      id: user.id,
      username: user.displayName,
      role: user.role,
      balance: user.balance,
      avatarHue: user.avatarHue,
      avatarKey: user.avatarKey,
      totalWagered: user.totalWagered,
      levelOverride: user.levelOverride,
    },
  };
});
