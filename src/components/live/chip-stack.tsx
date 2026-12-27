"use client";

import { formatChips } from "@shared/chips.mjs";
import { cn } from "@/lib/utils";

/**
 * A physical stack of chips, drawn from an amount.
 *
 * ============================================================================
 * A NUMBER TELLS YOU THE BET. A STACK TELLS YOU THE TABLE.
 * ============================================================================
 *
 * Reading six numbers around a felt and comparing them is work. Reading six
 * stacks is not — you can see who is committed and who is not without parsing
 * anything, which is the entire reason real chips are denominated by colour and
 * stacked rather than written down.
 *
 * So the amount is broken into denominations biggest-first, each rendered as a
 * disc, and the number is kept underneath for when the exact figure matters.
 */

/** Denomination, colour, and the point at which it starts appearing. */
const DENOMS = [
  { value: 100_000, ring: "#1b2340", face: "#3b4a7a" }, // 1,000 tokens
  { value: 25_000, ring: "#6d28d9", face: "#8b5cf6" }, //     250
  { value: 5_000, ring: "#166534", face: "#22c55e" }, //       50
  { value: 1_000, ring: "#b91c1c", face: "#ef4444" }, //       10
  { value: 100, ring: "#a16207", face: "#eab308" }, //          1
  { value: 10, ring: "#9ca3af", face: "#e5e7eb" }, //         0.1
];

/** At most this many discs, so a huge bet does not become a tower. */
const MAX_DISCS = 9;

export function ChipStack({
  credits,
  className,
  showAmount = true,
  size = 18,
}: {
  credits: number;
  className?: string;
  showAmount?: boolean;
  size?: number;
}) {
  if (credits <= 0) return null;

  // Break the amount down largest-first, exactly as a dealer would colour it up.
  const discs: Array<(typeof DENOMS)[number]> = [];
  let left = credits;

  for (const denom of DENOMS) {
    while (left >= denom.value && discs.length < MAX_DISCS) {
      discs.push(denom);
      left -= denom.value;
    }
    if (discs.length >= MAX_DISCS) break;
  }

  // A stake smaller than the smallest denomination still deserves one chip —
  // an empty space would read as "no bet".
  if (discs.length === 0) discs.push(DENOMS[DENOMS.length - 1]);

  const overlap = Math.round(size * 0.72);

  return (
    <span className={cn("inline-flex flex-col items-center", className)}>
      <span
        className="relative block"
        style={{ width: size, height: overlap * (discs.length - 1) + size * 0.5 + 4 }}
      >
        {/* Stacked bottom-up, so the tallest stacks read as taller. */}
        {discs.map((disc, index) => (
          <span
            key={index}
            className="absolute left-0 rounded-full border-2"
            style={{
              width: size,
              height: size * 0.5,
              bottom: index * (size * 0.28),
              background: disc.face,
              borderColor: disc.ring,
              // A hint of a rim, so a stack of one colour still shows its
              // individual chips.
              boxShadow: `inset 0 -2px 0 ${disc.ring}`,
            }}
          />
        ))}
      </span>

      {showAmount ? (
        <span className="tnum mt-0.5 text-[10px] font-black text-ink">
          {formatChips(credits, { compact: true })}
        </span>
      ) : null}
    </span>
  );
}
