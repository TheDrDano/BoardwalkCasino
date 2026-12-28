"use client";

import { useSyncExternalStore } from "react";

import { THEME_KEY } from "@/lib/theme-script";

/** Day or night. Until someone chooses, it's what their device prefers. */
export type Theme = "day" | "night";

const listeners = new Set<() => void>();

const theme = (): Theme => (document.documentElement.dataset.theme === "night" ? "night" : "day");

export function setTheme(next: Theme) {
  document.documentElement.dataset.theme = next;
  try {
    localStorage.setItem(THEME_KEY, next);
  } catch {
    // Storage can be blocked. Then the choice lasts until the page is reloaded.
  }
  listeners.forEach((listener) => listener());
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => void listeners.delete(listener);
}

export const useTheme = () => useSyncExternalStore(subscribe, theme, () => "day" as const);
