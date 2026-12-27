"use client";

import { useEffect, useRef } from "react";

import { BALL, ballAt, DROP, dropBall, FLOOR, PEG, pegsIn, pegX, ROW_HEIGHT, slotX, type Fall } from "@/components/play/physics/plinko";
import { plinkoMs, type BoardProps } from "@/components/play/solo-game";
import { color, Stage, usePlayback, useStage } from "@/components/play/stage";
import { cn } from "@/lib/utils";
import { PLINKO_TABLES } from "@shared/plinko.mjs";

type Risk = "low" | "medium" | "high";

/** A ball goes on bouncing in its slot for a moment after it counts, and then makes room. */
const SETTLE_MS = 700;
const FADE_MS = 400;
/** One after the other, so you can tell the balls apart. */
const TINTS = ["coral", "sunshine", "grass", "berry"];

type Drop = { id: string; fall: Fall; from: number; rows: number; risk: Risk; bucket: number; tint: string };
const SLOT_HEIGHT = 0.62;

export function PlinkoBoard({ result, input, setInput, busy }: BoardProps) {
  const rows = (input.rows as number) ?? 12;
  const risk = (input.risk as Risk) ?? "medium";
  const table = PLINKO_TABLES[risk][rows];

  useEffect(() => {
    if (input.rows === undefined) setInput({ rows: 12, risk: "medium" });
  }, [input.rows, setInput]);

  const detail = result?.detail as { path: number[]; bucket: number; rows: number; risk: Risk } | undefined;
  /** From old to new. The newest one stays in its slot until the next one falls. */
  const drops = useRef<Drop[]>([]);
  const dropped = useRef(0);

  const { canvas, repaint } = useStage((ctx, width, height) => {
    const across = rows + 2.3;
    const down = DROP + (rows - 1) * ROW_HEIGHT + FLOOR + SLOT_HEIGHT + 0.55;
    // The rows may lie further apart than usual when there's room to the sides, but not the
    // other way round, and only so far that it still looks like the same board.
    const unit = Math.min(width / across, height / down);
    const stretch = Math.min(1.45, width / across / unit);
    const x = (at: number) => width / 2 + at * unit * stretch;
    const above = (height - down * unit) / 2;
    const y = (at: number) => above + (DROP + 0.25 + at) * unit;

    const time = performance.now();
    // When another board is chosen, the last ball doesn't belong on it.
    const newest = drops.current.at(-1);
    const balls = drops.current
      .filter((drop) => drop.rows === rows && drop.risk === risk)
      .map((drop) => ({ ...drop, now: time - drop.from, past: time - drop.from - drop.fall.landed }))
      .filter((drop) => drop.id === newest?.id || drop.past < SETTLE_MS + FADE_MS);

    /* ------------------------------------------------------------- slots */
    const top = y((rows - 1) * ROW_HEIGHT + FLOOR + BALL + 0.04);
    const slotWidth = unit * stretch * 0.92;
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    table.forEach((pays, slot) => {
      const last = balls.findLast((ball) => ball.bucket === slot && ball.past >= 0);
      const hit = last !== undefined;
      const press = hit ? Math.max(0, 1 - last.past / 260) * unit * 0.16 : 0;
      ctx.fillStyle = hit
        ? "white"
        : color(pays >= 10 ? "berry" : pays >= 3 ? "coral" : pays >= 1 ? "sunshine" : "sea");
      ctx.beginPath();
      ctx.roundRect(x(slotX(rows, slot)) - slotWidth / 2, top + press, slotWidth, unit * SLOT_HEIGHT, unit * 0.14);
      ctx.fill();
      const text = `${pays}×`;
      const size = Math.min(unit * 0.36, (slotWidth * 1.55) / text.length);
      ctx.font = `900 ${size}px ${getComputedStyle(ctx.canvas).fontFamily}`;
      ctx.fillStyle = !hit && (pays < 1 || pays >= 10) ? "white" : color("ink");
      ctx.fillText(text, x(slotX(rows, slot)), top + press + (unit * SLOT_HEIGHT) / 2);
    });

    /* -------------------------------------------------------------- pegs */
    const glows = new Map<number, number>();
    for (const { fall, now } of balls) {
      for (const { row, peg, at } of fall.hits) {
        const glow = 1 - (now - at) / 420;
        if (at <= now && glow > (glows.get(row * 100 + peg) ?? 0)) glows.set(row * 100 + peg, glow);
      }
    }
    for (let row = 0; row < rows; row += 1) {
      for (let peg = 0; peg < pegsIn(row); peg += 1) {
        const glow = glows.get(row * 100 + peg) ?? 0;
        const cx = x(pegX(row, peg));
        const cy = y(row * ROW_HEIGHT);
        if (glow > 0) {
          ctx.fillStyle = `rgba(255,255,255,${glow * 0.35})`;
          ctx.beginPath();
          ctx.arc(cx, cy, unit * (PEG + 0.26 * (1.2 - glow)), 0, Math.PI * 2);
          ctx.fill();
        }
        ctx.fillStyle = glow > 0 ? color("sunshine") : "rgba(255,255,255,.88)";
        ctx.beginPath();
        ctx.arc(cx, cy, unit * PEG, 0, Math.PI * 2);
        ctx.fill();
      }
    }

    /* ------------------------------------------------------------- balls */
    const radius = unit * BALL;
    for (const { id, fall, tint, now, past } of balls) {
      const here = id === newest?.id ? 1 : Math.min(1, 1 - (past - SETTLE_MS) / FADE_MS);
      const paint = color(tint);
      const deep = color(`${tint}-deep`);
      for (let back = past >= 0 ? 0 : 6; back >= 0; back -= 1) {
        const ball = ballAt(fall, now - back * 22);
        const cx = x(ball.x);
        const cy = y(ball.y);
        if (back > 0) {
          ctx.globalAlpha = 0.05 * (7 - back);
          ctx.fillStyle = paint;
        } else {
          ctx.globalAlpha = here;
          const shine = ctx.createRadialGradient(cx - radius * 0.35, cy - radius * 0.4, radius * 0.1, cx, cy, radius);
          shine.addColorStop(0, "white");
          shine.addColorStop(0.35, paint);
          shine.addColorStop(1, deep);
          ctx.fillStyle = shine;
        }
        ctx.beginPath();
        ctx.arc(cx, cy, radius, 0, Math.PI * 2);
        ctx.fill();
      }
    }
    ctx.globalAlpha = 1;
  });

  // The newest ball lands last, so by the time it's done, so are the ones before it.
  const landMs = plinkoMs(detail?.rows ?? rows);
  usePlayback(
    result?.betId,
    landMs + SETTLE_MS + FADE_MS,
    (elapsed) => {
      const now = performance.now();
      if (drops.current.at(-1)?.id !== result!.betId) {
        drops.current = drops.current.filter((drop) => now - drop.from < drop.fall.landed + SETTLE_MS + FADE_MS);
        drops.current.push({
          id: result!.betId,
          fall: dropBall(detail!.path, landMs),
          from: now - elapsed,
          rows: detail!.rows,
          risk: detail!.risk,
          bucket: detail!.bucket,
          tint: TINTS[dropped.current % TINTS.length],
        });
        dropped.current += 1;
      }
      repaint();
    },
    landMs,
  );

  return (
    <div className="flex min-h-[520px] flex-1 flex-col gap-4">
      <Stage
        canvas={canvas}
        className="min-h-[340px] rounded-3xl border-[6px] border-sea bg-linear-to-b from-sea-deep to-ink shadow-lg"
      />

      <div className="grid items-end gap-4 sm:grid-cols-2">
        <div className="flex gap-2">
          {(["low", "medium", "high"] as const).map((value) => (
            <button
              key={value}
              type="button"
              disabled={busy}
              onClick={() => setInput({ rows, risk: value })}
              className={cn(
                "flex-1 rounded-lg border py-2.5 text-sm font-bold capitalize transition-colors",
                risk === value
                  ? "border-coral/60 bg-coral/15 text-coral-deep"
                  : "border-line bg-sand/40 text-ink-faint hover:text-ink",
              )}
            >
              {value}
            </button>
          ))}
        </div>

        <label className="block">
          <span className="mb-1.5 block text-xs font-bold uppercase tracking-wide text-ink-faint">
            Rows: <span className="tnum text-ink">{rows}</span>
          </span>
          <input
            type="range"
            min={8}
            max={16}
            value={rows}
            disabled={busy}
            onChange={(event) => setInput({ rows: Number(event.target.value), risk })}
            className="w-full accent-coral"
          />
        </label>
      </div>
    </div>
  );
}
