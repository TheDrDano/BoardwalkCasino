import { route } from "@/app/api/_lib";
import { limitSignUp } from "@/server/limits";
import { cancelSignup, pendingSignup, startSignup } from "@/server/signup";

export const dynamic = "force-dynamic";

/** The sign-up this browser is halfway through, for the page that asks for the code. */
export const GET = route(async () => {
  const pending = await pendingSignup();
  return { pending: pending && { email: pending.email, username: pending.username } };
});

export const POST = route(async (request) => {
  limitSignUp(request.headers);
  return startSignup(await request.formData());
});

export const DELETE = route(async () => {
  await cancelSignup();
  return { next: "/register" };
});
