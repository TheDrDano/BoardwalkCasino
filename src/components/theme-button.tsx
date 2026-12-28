"use client";

import { Icon } from "@/components/icons";
import { setTheme, useTheme } from "@/lib/theme";
import { cn } from "@/lib/utils";

/** Switches between day and night. */
export function ThemeButton({ className }: { className?: string }) {
  const night = useTheme() === "night";
  const label = night ? "Switch to day" : "Switch to night";
  return (
    <button
      type="button"
      onClick={() => setTheme(night ? "day" : "night")}
      aria-label={label}
      title={label}
      className={cn(
        "rounded-xl border border-line bg-mist px-2.5 py-2 text-ink-faint transition-colors hover:text-ink",
        className,
      )}
    >
      <Icon name={night ? "sun" : "moon"} size={18} />
    </button>
  );
}
