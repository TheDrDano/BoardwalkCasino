"use client";

import { useRouter } from "next/navigation";
import { useEffect } from "react";

/** Reloads the numbers on the page now and then, while someone is looking at it. */
export function AutoRefresh({ seconds }: { seconds: number }) {
  const router = useRouter();
  useEffect(() => {
    const timer = setInterval(() => {
      if (document.visibilityState === "visible") router.refresh();
    }, seconds * 1000);
    return () => clearInterval(timer);
  }, [router, seconds]);
  return null;
}
