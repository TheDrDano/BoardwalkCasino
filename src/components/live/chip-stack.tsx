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

/** Denomination in tokens, and its colours: the chip and the shade of its edge. */
const DENOMS = [
  { value: 5_000, face: "oklch(0.7 0.15 72)", edge: "oklch(0.55 0.13 62)" },
  { value: 1_000, face: "oklch(0.5 0.19 298)", edge: "oklch(0.37 0.16 298)" },
  { value: 100, face: "oklch(0.32 0.04 268)", edge: "oklch(0.2 0.03 268)" },
  { value: 25, face: "oklch(0.58 0.15 150)", edge: "oklch(0.43 0.12 152)" },
  { value: 5, face: "oklch(0.57 0.21 26)", edge: "oklch(0.43 0.17 25)" },
  { value: 1, face: "oklch(0.9 0.01 250)", edge: "oklch(0.72 0.02 250)" },
];

/** At most this many discs, so a huge bet does not become a tower. */
const MAX_DISCS = 6;

/** The height of one chip in the stack, where a chip is 40 wide. */
const THICK = 6;

export function ChipStack({
  credits,
  className,
  amountClassName,
  showAmount = true,
  size = 28,
}: {
  credits: number;
  className?: string;
  amountClassName?: string;
  showAmount?: boolean;
  /** Width in px. */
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

  const height = 20 + discs.length * THICK;
  return (
    <span className={cn("inline-flex flex-col items-center", className)}>
      <svg width={size} height={(size * height) / 42} viewBox={`-21 ${10 - height} 42 ${height}`} aria-hidden>
        <ellipse cx="2" cy="1.5" rx="19" ry="8" fill="rgba(0,0,0,.35)" />
        {/* From the bottom up. Only the sides and the last top can be seen. */}
        {discs.map((disc, index) => (
          <g key={index} transform={`translate(0 ${-index * THICK})`}>
            <path d={`M-19 ${-THICK}V0A19 8 0 0 0 19 0V${-THICK}Z`} fill={disc.edge} />
            {[-1, 0, 1].map((spot) => {
              const x = spot * 11.5;
              const y = 8 * Math.sqrt(1 - (x / 19) ** 2);
              return (
                <path
                  key={spot}
                  d={`M${x - 2.2} ${y - THICK}h4.400v${THICK}h-4.400Z`}
                  fill="white"
                  opacity="0.85"
                />
              );
            })}
            <ellipse cy={-THICK} rx="19" ry="8" fill={disc.face} stroke={disc.edge} strokeWidth="0.7" />
            <ellipse
              cy={-THICK}
              rx="16.5"
              ry="6.8"
              fill="none"
              stroke="white"
              strokeWidth="2.6"
              strokeDasharray="5 7.6"
              opacity="0.85"
            />
            <ellipse
              cy={-THICK}
              rx="11"
              ry="4.5"
              fill="none"
              stroke="white"
              strokeWidth="0.7"
              opacity="0.7"
            />
          </g>
        ))}
      </svg>

      {showAmount ? (
        <span
          className={cn(
            "tnum mt-0.5 text-[11px] font-black text-ink group-data-felt/felt:text-white",
            amountClassName,
          )}
        >
          {formatChips(credits, { compact: true })}
        </span>
      ) : null}
    </span>
  );
}
