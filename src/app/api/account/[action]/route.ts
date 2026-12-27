import { route } from "@/app/api/_lib";
import {
  changeAvatar,
  changeEmail,
  changePassword,
  changeUsername,
  deleteAccount,
  type AccountState,
} from "@/server/account";
import { AuthError } from "@/server/auth";

export const dynamic = "force-dynamic";

const ACTIONS: Record<string, (form: FormData) => Promise<AccountState>> = {
  username: changeUsername,
  email: changeEmail,
  password: changePassword,
  avatar: changeAvatar,
  delete: deleteAccount,
};

/** The forms on the profile page. Each one checks the session itself. */
export const POST = route<{ params: Promise<{ action: string }> }>(async (request, context) => {
  const { action } = await context.params;
  if (!Object.hasOwn(ACTIONS, action)) throw new AuthError("Not found.", 404);
  return ACTIONS[action](await request.formData());
});
