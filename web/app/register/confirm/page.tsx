import type { Metadata } from "next";

import { ConfirmSignup } from "@/components/confirm-signup";

export const metadata: Metadata = { title: "Confirm your email" };

export default function ConfirmPage() {
  return <ConfirmSignup />;
}
