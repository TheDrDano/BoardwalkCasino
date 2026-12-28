import type { Metadata } from "next";

import { Profile } from "@/components/profile";

export const metadata: Metadata = { title: "Your bets" };

export default function ProfilePage() {
  return <Profile tab="bets" />;
}
