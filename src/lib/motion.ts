"use client";

import { useSyncExternalStore } from "react";

/**
 * How much moves on this device.
 *
 * - `full`: everything.
 * - `calm`: the game itself, such as the ball, the dice and the reels, but no confetti, shaking
 *   or flashing. This is where someone starts whose computer asks for less motion.
 * - `off`: only the result.
 *
 * Asking the computer isn't enough to go to `off`. Windows also asks for less motion on remote
 * desktops and when its own window effects are off, and a wheel that never turns isn't a game.
 */
export const MOTIONS = ["full", "calm", "off"] as const;
export type Motion = (typeof MOTIONS)[number];
export const MOTION_LABELS: Record<Motion, string> = {
  full: "Everything",
  calm: "Games only",
  off: "Off",
};

const KEY = "motion";
const listeners = new Set<() => void>();
/** Read once, because the animations ask on every frame. */
let chosen: Motion | null | undefined;

export function motion(): Motion {
  if (chosen === undefined) {
    chosen = null;
    try {
      chosen = MOTIONS.find((one) => one === localStorage.getItem(KEY)) ?? null;
    } catch {
      // Storage can be blocked. Then the choice lasts until the page is reloaded.
    }
  }
  return chosen ?? (matchMedia("(prefers-reduced-motion: reduce)").matches ? "calm" : "full");
}

export function setMotion(next: Motion) {
  chosen = next;
  try {
    localStorage.setItem(KEY, next);
  } catch {
    // As above.
  }
  listeners.forEach((listener) => listener());
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => void listeners.delete(listener);
}

export const useMotion = () => useSyncExternalStore(subscribe, motion, () => "full" as const);
