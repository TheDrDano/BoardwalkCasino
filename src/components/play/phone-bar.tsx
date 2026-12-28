"use client";

import type { ReactNode } from "react";

/**
 * The main button again, just above the menu on a phone. At roulette the chips go down a long way
 * below the button that spins the wheel.
 */
export function PhoneBar({ children }: { children: ReactNode }) {
  return (
    <div
      className="fixed inset-x-0 z-30 border-t-2 border-line bg-paper/95 px-3 py-2 backdrop-blur lg:hidden"
      style={{ bottom: "calc(3.25rem + env(safe-area-inset-bottom))" }}
    >
      <div className="mx-auto flex max-w-lg gap-2">{children}</div>
    </div>
  );
}
