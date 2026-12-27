import { route } from "@/app/api/_lib";
import { leaderboard } from "@/server/public";

export const dynamic = "force-dynamic";

export const GET = route(async () => leaderboard());
