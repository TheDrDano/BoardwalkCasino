import { clsx, type ClassValue } from "clsx";
import { twMerge } from "tailwind-merge";

export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs));
}

/** "3m ago", "just now". Compact enough for a chat line or a bet ticker. */
export function timeAgo(input: Date | string | number): string {
  const then = new Date(input).getTime();
  const seconds = Math.floor((Date.now() - then) / 1000);

  if (seconds < 45) return "just now";
  if (seconds < 3600) return `${Math.floor(seconds / 60)}m ago`;
  if (seconds < 86_400) return `${Math.floor(seconds / 3600)}h ago`;
  return `${Math.floor(seconds / 86_400)}d ago`;
}

/**
 * A stable colour per player, derived from the hue stored on their row.
 *
 * Deriving it in the browser from the username instead would be one fewer
 * column, and would also mean the colour changes if a display name is ever
 * edited — so the person you have been sitting next to all evening suddenly
 * looks like someone else.
 */
export function avatarStyle(hue: number) {
  return {
    background: `linear-gradient(135deg, oklch(0.62 0.19 ${hue}), oklch(0.45 0.16 ${(hue + 40) % 360}))`,
  };
}
