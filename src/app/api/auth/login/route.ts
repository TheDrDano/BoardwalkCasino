import { route } from "@/app/api/_lib";
import { authenticate, createSession } from "@/server/auth";
import { forgiveSignIn, limitSignIn } from "@/server/limits";

export const dynamic = "force-dynamic";

export const POST = route(async (request) => {
  const form = await request.formData();
  const identifier = String(form.get("username") ?? "");
  const password = String(form.get("password") ?? "");
  if (!identifier || !password) return { error: "Enter a username and password." };

  limitSignIn(request.headers, identifier);
  const user = await authenticate(identifier, password);

  // One message for both failures. "No such user" would turn this form into a way to find out
  // who has an account here.
  if (!user) return { error: "Wrong username or password." };
  forgiveSignIn(request.headers, identifier);
  if (user.banned) return { error: user.banReason ?? "This account is suspended." };

  await createSession(user.id);
  return { next: "/" };
});
