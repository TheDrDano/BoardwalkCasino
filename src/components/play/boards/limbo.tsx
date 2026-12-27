"use client";

import { useEffect, useRef, useState } from "react";

import { drawBurst, drawNight, drawRocket, drawSparks, PIER } from "@/components/play/night";
import { LIMBO_MS, type BoardProps } from "@/components/play/solo-game";
import { Stage, usePlayback, useStage } from "@/components/play/stage";
import { cn } from "@/lib/utils";

/** How long the sparks are still there after the bang. */
const AFTER_MS = 1_900;
/** Where the target's line is, from the top. */
const LINE = 0.36;

/** How high a multiplier is, in parts of the way to the line. Anything above goes on more slowly. */
function heightOf(value: number, target: number): number {
  const part = Math.log(Math.max(1, value)) / Math.log(target);
  return part <= 1 ? part : 1 + 0.42 * (1 - Math.exp(-(part - 1) * 1.4));
}

export function LimboBoard({ result, revealing, input, setInput, busy }: BoardProps) {
  const target = (input.target as number) ?? 2;

  useEffect(() => {
    if (input.target === undefined) setInput({ target: 2 });
  }, [input.target, setInput]);

  const roll = (result?.detail.roll as number | undefined) ?? null;
  const won = Boolean(result?.detail.won);
  const chance = (100 / target) * 0.99;
  // The rocket belongs to the target it was sent up for, also when you pick another one after.
  const aimed = useRef(target);
  const clock = useRef<number | null>(null);
  const [shown, setShown] = useState<number | null>(roll);

  const valueAt = (elapsed: number) => {
    const u = Math.min(1, Math.max(0, elapsed / LIMBO_MS));
    return Math.exp(Math.log(Math.max(1, roll ?? 1)) * (1 - (1 - u) ** 2.2));
  };

  const { canvas, repaint } = useStage((ctx, w, h) => {
    const elapsed = clock.current;
    const now = performance.now();
    drawNight(ctx, w, h, now);
    const size = Math.min(w / 620, h / 380);
    const ground = h * PIER;

    const line = h * LINE;
    ctx.strokeStyle = "rgba(255,255,255,.75)";
    ctx.lineWidth = 2;
    ctx.setLineDash([9, 8]);
    ctx.beginPath();
    ctx.moveTo(0, line);
    ctx.lineTo(w, line);
    ctx.stroke();
    ctx.setLineDash([]);
    const label = `${(elapsed === null ? target : aimed.current).toFixed(2)}×`;
    ctx.font = `900 ${17 * size}px ${getComputedStyle(ctx.canvas).fontFamily}`;
    const wide = ctx.measureText(label).width + 20 * size;
    ctx.fillStyle = "oklch(0.8 0.15 78)";
    ctx.beginPath();
    ctx.roundRect(w - wide - 12, line - 14 * size, wide, 28 * size, 8 * size);
    ctx.fill();
    ctx.fillStyle = "oklch(0.28 0.05 268)";
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText(label, w - wide / 2 - 12, line + 1);

    const x = w * 0.56;
    const start = ground - 30 * size;
    const yAt = (when: number) => start - (start - line) * heightOf(valueAt(when), aimed.current);
    if (elapsed === null) {
      drawRocket(ctx, x, start, -Math.PI / 2, size, now, false);
      return;
    }
    const y = yAt(Math.min(elapsed, LIMBO_MS));
    drawSparks(
      ctx,
      elapsed,
      (back) =>
        elapsed - back < 0 || elapsed - back > LIMBO_MS ? null : { x, y: yAt(elapsed - back) + 16 * size },
      size,
    );
    if (elapsed < LIMBO_MS) drawRocket(ctx, x, y, -Math.PI / 2, size, now);
    else drawBurst(ctx, x, y, elapsed - LIMBO_MS, h * (won ? 0.34 : 0.22), roll! * 97, !won);
  });

  usePlayback(
    result?.betId,
    LIMBO_MS + AFTER_MS,
    (elapsed) => {
      if (elapsed < 40) aimed.current = target;
      clock.current = elapsed;
      const value = elapsed >= LIMBO_MS ? roll! : valueAt(elapsed);
      setShown(Math.floor(value * 100) / 100);
      repaint();
    },
    LIMBO_MS,
  );

  return (
    <div className="flex min-h-[520px] flex-1 flex-col gap-4">
      <Stage canvas={canvas} className="min-h-[290px] rounded-3xl shadow-lg">
        <p
          className={cn(
            "tnum pointer-events-none absolute left-5 top-4 text-6xl font-black leading-none [text-shadow:0_3px_12px_rgba(0,0,0,.6)] sm:left-7 sm:top-6 sm:text-7xl",
            shown === null || revealing ? "text-white" : won ? "text-[oklch(0.85_0.19_145)]" : "text-[oklch(0.76_0.17_25)]",
          )}
          role="status"
          aria-label={shown === null || revealing ? "Going up" : `${roll?.toFixed(2)} times`}
        >
          {shown === null ? "1.00" : shown.toFixed(2)}×
        </p>
      </Stage>

      <div className="mx-auto grid w-full max-w-3xl items-end gap-x-6 gap-y-3 sm:grid-cols-2">
        <label className="block">
          <span className="mb-1.5 flex justify-between text-[11px] font-bold uppercase tracking-wide text-ink-faint">
            Target multiplier
            <span className="normal-case tracking-normal">
              Win chance <span className="tnum text-ink">{chance.toFixed(chance < 1 ? 4 : 2)}%</span>
            </span>
          </span>
          <input
            type="number"
            min={1.01}
            max={1_000_000}
            step={0.01}
            value={target}
            disabled={busy}
            onChange={(event) => setInput({ target: Math.max(1.01, Number(event.target.value) || 1.01) })}
            className="tnum w-full rounded-xl border border-line bg-sand/70 px-3 py-2.5 text-center text-2xl font-black outline-none focus:border-sea/60"
          />
        </label>

        <div className="flex gap-2">
          {[1.5, 2, 5, 10, 100].map((value) => (
            <button
              key={value}
              type="button"
              disabled={busy}
              onClick={() => setInput({ target: value })}
              className={cn(
                "tnum flex-1 rounded-lg border py-3 text-sm font-bold transition-colors",
                target === value
                  ? "border-coral/60 bg-coral/15 text-coral-deep"
                  : "border-line bg-sand/40 text-ink-faint hover:text-ink",
              )}
            >
              {value}×
            </button>
          ))}
        </div>
      </div>
    </div>
  );
}
