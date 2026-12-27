import Link from "next/link";

import { Panel } from "@/components/ui";

/** A page or player that doesn't exist, or a page your role doesn't open. */
export default function AdminNotFound() {
  return (
    <Panel className="mx-auto mt-16 max-w-sm p-8 text-center">
      <p className="font-black text-ink">There&apos;s nothing here for you</p>
      <p className="mt-1 text-sm text-ink-soft">
        It doesn&apos;t exist anymore, or your role can&apos;t open it.
      </p>
      <Link href="/manage" className="mt-4 inline-block text-sm font-bold text-sea-deep hover:underline">
        Back to the overview
      </Link>
    </Panel>
  );
}
