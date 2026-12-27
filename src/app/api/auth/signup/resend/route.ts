import { route } from "@/app/api/_lib";
import { limitSignUp } from "@/server/limits";
import { resendSignupCode } from "@/server/signup";

export const dynamic = "force-dynamic";

export const POST = route(async (request) => {
  limitSignUp(request.headers);
  return resendSignupCode();
});
