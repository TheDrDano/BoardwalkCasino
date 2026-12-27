import { route } from "@/app/api/_lib";
import { lobby } from "@/server/public";

export const dynamic = "force-dynamic";

export const GET = route(async () => lobby());
