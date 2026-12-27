import Link from "next/link";

import { Button, Panel } from "@/components/ui";

export default function NotFound() {
  return (
    <div className="mx-auto max-w-md px-4 py-20">
      <Panel className="p-7 text-center">
        <h1 className="sign-text text-2xl font-black text-coral">There&apos;s nothing here</h1>
        <p className="mt-2 text-sm text-ink-soft">That page doesn&apos;t exist, or it has moved.</p>
        <Link href="/">
          <Button className="mt-5">To the lobby</Button>
        </Link>
      </Panel>
    </div>
  );
}
