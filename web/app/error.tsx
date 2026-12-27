"use client";

import { useEffect, useState } from "react";

import { Button, Panel } from "@/components/ui";

/**
 * After a deploy, a tab that was already open asks for files that don't exist anymore. Loading
 * the page again fixes that, so that happens by itself, once.
 */
export default function PageError({ error }: { error: Error }) {
  const [reloading, setReloading] = useState(false);

  useEffect(() => {
    console.error(error);
    if (!/load(ing)? (css )?chunk/i.test(error.message)) return;
    try {
      const last = Number(sessionStorage.getItem("reloaded") ?? 0);
      if (Date.now() - last < 60_000) return;
      sessionStorage.setItem("reloaded", String(Date.now()));
    } catch {
      return; // Without storage there's no telling whether this would go on forever.
    }
    setReloading(true);
    location.reload();
  }, [error]);

  if (reloading) return null;
  return (
    <div className="mx-auto max-w-md px-4 py-20">
      <Panel className="p-7 text-center">
        <h1 className="sign-text text-2xl font-black text-coral">This page broke</h1>
        <p className="mt-2 text-sm text-ink-soft">
          Your tokens are safe, and a round you had open is still there.
        </p>
        <Button className="mt-5" onClick={() => location.reload()}>
          Load it again
        </Button>
      </Panel>
    </div>
  );
}
