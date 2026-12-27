import { route } from "@/app/api/_lib";
import { confirmSignup } from "@/server/signup";

export const dynamic = "force-dynamic";

/** Guesses are counted per sign-up in the database, so there's no limit per address here. */
export const POST = route(async (request) => confirmSignup(await request.formData()));
