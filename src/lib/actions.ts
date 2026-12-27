import { api, messageOf } from "@/lib/api";

/**
 * What the site's forms submit to.
 *
 * Shaped for React's `useActionState`: they take the last state and the form, and return the
 * next state. A failed request becomes an `error` in the form instead of a crashed page.
 */
export type FormState = { error?: string; ok?: string; email?: string; next?: string };

const submit =
  (path: string, method = "POST") =>
  async (_previous: FormState, form: FormData): Promise<FormState> => {
    try {
      return await api<FormState>(path, { method, body: method === "POST" ? form : undefined });
    } catch (error) {
      return { error: messageOf(error) };
    }
  };

export const signIn = submit("/api/auth/login");
export const startSignup = submit("/api/auth/signup");
export const confirmSignup = submit("/api/auth/signup/confirm");
export const resendSignupCode = submit("/api/auth/signup/resend");
export const cancelSignup = submit("/api/auth/signup", "DELETE");

export const changeUsername = submit("/api/account/username");
export const changeEmail = submit("/api/account/email");
export const changePassword = submit("/api/account/password");
export const changeAvatar = submit("/api/account/avatar");
export const deleteAccount = submit("/api/account/delete");
export const disconnectGoogle = submit("/api/auth/google", "DELETE");

/** What /api/auth/google/callback puts in the address when it couldn't sign someone in. */
export const GOOGLE_ERRORS: Record<string, string> = {
  google_off: "Google sign-in isn't set up here yet.",
  google_busy: "Too many tries. Wait a few minutes and try again.",
  google_expired: "That Google sign-in took too long. Try again.",
  google_cancelled: "Google sign-in was cancelled.",
  google_failed: "Google sign-in didn't go through. Try again.",
  google_banned: "This account is suspended.",
  google_blocked: "That email address can't be used here.",
  google_email_taken:
    "You already have an account with that email. Sign in with your password, then connect Google in your profile.",
  google_linked_elsewhere: "That Google account is connected to a different player.",
};
