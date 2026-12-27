"use client";

import { useRef, useState } from "react";

import { color, usePlayback, useStage } from "@/components/play/stage";
import { Chips } from "@/components/ui";
import { motion } from "@/lib/motion";

const LAST_MS = 2_600;
/** From this many times the stake it gets a sign as well. */
const BIG = 5;

type Bit = { x: number; vx: number; vy: number; turn: number; spin: number; coin: boolean; tint: string; late: number };

/** Coins and confetti over the board when a bet wins: a handful for a small win, a shower for a big one. */
export function Celebrate({ win }: { win: { id: string; multiplier: number; profit: number } | null }) {
  const clock = useRef(LAST_MS);
  const bits = useRef<{ id?: string; list: Bit[] }>({ list: [] });
  const [over, setOver] = useState<string | undefined>(win?.id);

  const { canvas, repaint } = useStage((ctx, w, h) => {
    const t = clock.current / 1000;
    if (!win || clock.current >= LAST_MS) return;
    ctx.globalAlpha = Math.min(1, (LAST_MS - clock.current) / 500);
    for (const bit of bits.current.list) {
      const age = t - bit.late;
      if (age < 0) continue;
      const slow = (1 - Math.exp(-0.9 * age)) / 0.9;
      const x = (bit.x + bit.vx * slow) * w;
      const y = h + 20 + (bit.vy * slow + 0.62 * age * age) * h;
      if (y > h + 30) continue;
      const turned = Math.cos(bit.turn + bit.spin * age);
      ctx.save();
      ctx.translate(x, y);
      if (bit.coin) {
        ctx.scale(1, Math.max(0.12, Math.abs(turned)));
        ctx.fillStyle = color("sunshine-deep");
        ctx.beginPath();
        ctx.arc(0, 0, 13, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = turned > 0 ? "oklch(0.86 0.15 85)" : color("sunshine");
        ctx.beginPath();
        ctx.arc(0, 0, 11, 0, Math.PI * 2);
        ctx.fill();
        ctx.strokeStyle = "oklch(0.6 0.13 64)";
        ctx.lineWidth = 1.5;
        ctx.beginPath();
        ctx.arc(0, 0, 7, 0, Math.PI * 2);
        ctx.stroke();
      } else {
        ctx.rotate(bit.turn + bit.spin * 0.3 * age);
        ctx.scale(1, turned);
        ctx.fillStyle = bit.tint;
        ctx.fillRect(-5, -3.5, 10, 7);
      }
      ctx.restore();
    }
    ctx.globalAlpha = 1;
  });

  usePlayback(win?.id, LAST_MS, (elapsed) => {
    if (bits.current.id !== win!.id) {
      const count = Math.round(Math.min(150, 14 + 22 * Math.log2(1 + win!.multiplier)));
      const tints = ["coral", "sea", "sunshine", "grass", "berry"].map(color);
      bits.current = {
        id: win!.id,
        list: Array.from({ length: count }, (_, index) => {
          const left = index % 2 === 0;
          return {
            x: left ? 0.06 : 0.94,
            vx: (left ? 1 : -1) * (0.08 + Math.random() * 0.62),
            vy: -(0.95 + Math.random() * 0.65),
            turn: Math.random() * 6,
            spin: 7 + Math.random() * 9,
            coin: index % 5 < 2,
            tint: tints[index % tints.length],
            late: Math.random() * (win!.multiplier >= BIG ? 0.7 : 0.18),
          };
        }),
      };
    }
    clock.current = motion() === "full" ? elapsed : LAST_MS;
    repaint();
    if (elapsed >= LAST_MS) setOver(win!.id);
  });

  return (
    <div className="pointer-events-none absolute inset-0 z-20 overflow-hidden rounded-[inherit]" aria-hidden>
      <canvas ref={canvas} className="absolute inset-0 h-full w-full" />
      {win && win.multiplier >= BIG && over !== win.id ? (
        <div key={win.id} className="absolute inset-0 flex items-center justify-center">
          <div className="cabinet animate-pop rounded-3xl px-10 py-5 text-center">
            <p className="text-sm font-black uppercase tracking-[0.25em] text-white">
              {win.multiplier >= 50 ? "Huge win" : "Big win"}
            </p>
            <p className="tnum text-6xl font-black text-sunshine [text-shadow:0_3px_0_oklch(0.35_0.14_25)]">
              {win.multiplier.toFixed(2)}×
            </p>
            <p className="font-black text-white">
              <Chips credits={win.profit} showSign />
            </p>
          </div>
        </div>
      ) : null}
    </div>
  );
}
