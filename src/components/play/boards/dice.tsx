"use client";

import { useEffect, useRef, useState } from "react";

import { Icon } from "@/components/icons";
import { apply, lyingDice, poseAt, SIDES, throwDice, type Pose, type Throw } from "@/components/play/physics/dice";
import { DICE_MS, type BoardProps } from "@/components/play/solo-game";
import { color, Stage, usePlayback, useStage } from "@/components/play/stage";
import { cn } from "@/lib/utils";

/** How far the camera is tilted from looking straight down. */
const TILT = 0.5;
const COS = Math.cos(TILT);
const SIN = Math.sin(TILT);

/** 47.32 is four dice: a 40, a 7, a .3 and a .02. */
const LABELS = [
  (digit: number) => `${digit}0`,
  (digit: number) => String(digit),
  (digit: number) => `.${digit}`,
  (digit: number) => `.0${digit}`,
];
const digitsOf = (roll: number) => [...Math.round(roll * 100).toString().padStart(4, "0")].map(Number);

/** The table in die sizes, for a canvas of this many pixels. */
function tableFor(width: number, height: number) {
  const unit = Math.min(width / 8.2, height / 7);
  return { unit, width: width / unit, depth: (height / unit - 0.9) / COS };
}

export function DiceBoard({ result, revealing, input, setInput, busy }: BoardProps) {
  const target = (input.target as number) ?? 50;
  const direction = (input.direction as "under" | "over") ?? "under";

  // Seed the input on mount so the first bet does not post an empty object and
  // fail validation.
  useEffect(() => {
    if (input.target === undefined) setInput({ target: 50, direction: "under" });
  }, [input.target, setInput]);

  const winning = direction === "under" ? target * 100 : 10_000 - target * 100 - 1;
  const chance = (winning / 10_000) * 100;
  const payout = winning > 0 ? Math.floor((10_000 / winning) * 0.99 * 100) / 100 : 0;

  const roll = (result?.detail.roll as number | undefined) ?? null;
  const won = result?.detail.won as boolean | undefined;
  const digits = roll === null ? [0, 0, 0, 0] : digitsOf(roll);

  const run = useRef<{ id: string; dice: Throw } | null>(null);
  const clock = useRef(0);
  /** Which dice have stopped, for the numbers above the table. */
  const [stopped, setStopped] = useState([true, true, true, true]);

  const { canvas, repaint } = useStage((ctx, width, height) => {
    const current = run.current?.dice;
    const table = tableFor(width, height);
    // After a resize the last throw keeps its own table, scaled to fit.
    const unit = current ? Math.min(width / current.width, height / (current.depth * COS + 0.9)) : table.unit;
    const wide = (current?.width ?? table.width) * unit;
    ctx.translate((width - wide) / 2, 0);
    const poses = current
      ? LABELS.map((_, die) => poseAt(current, die, clock.current / 1000))
      : lyingDice(digits, table.width, table.depth);
    drawDice(ctx, poses, unit);
  });

  usePlayback(result?.betId, DICE_MS, (elapsed) => {
    if (run.current?.id !== result!.betId) {
      const { clientWidth, clientHeight } = canvas.current!;
      const table = tableFor(clientWidth, clientHeight);
      run.current = {
        id: result!.betId,
        dice: throwDice(digits, table.width, table.depth, DICE_MS / 1000),
      };
    }
    clock.current = elapsed;
    const now = run.current!.dice.stops.map((stop) => elapsed >= stop * 1000 - 20);
    setStopped((before) => (before.join() === now.join() ? before : now));
    repaint();
  });

  const waiting = result !== null && run.current?.id !== result.betId;
  const known = (die: number) => !waiting && stopped[die];

  return (
    <div className="flex min-h-[540px] flex-1 flex-col gap-4">
      <p
        className={cn(
          "tnum text-center text-6xl font-black leading-none transition-colors sm:text-7xl",
          roll === null ? "text-rail" : revealing ? "text-ink" : won ? "text-grass sign-text" : "text-berry",
        )}
        role="status"
        aria-label={roll === null || revealing ? "Rolling" : `Rolled ${roll.toFixed(2)}`}
      >
        {digits.map((digit, die) => (
          <span key={die}>
            {die === 2 ? "." : null}
            {/* Every digit is as wide as the others, so nothing moves when one appears. */}
            <span className={cn("inline-block w-[1ch] text-center", !known(die) && "text-rail")}>
              {known(die) ? digit : "–"}
            </span>
          </span>
        ))}
      </p>

      <Stage
        canvas={canvas}
        className="felt-surface min-h-[230px] rounded-3xl border-[10px] border-sunshine-deep shadow-lg"
      />

      {/* The slider track doubles as the odds display: the coloured span IS the
          winning range, so the bet is legible without reading the numbers. */}
      <div className="px-2">
        <div className="relative h-4 rounded-full bg-berry/25">
          <div
            className="absolute inset-y-0 rounded-full bg-grass/70"
            style={
              direction === "under"
                ? { left: 0, width: `${target}%` }
                : { left: `${target}%`, right: 0 }
            }
          />
          {roll !== null && !revealing ? (
            <div
              className="absolute -top-1.5 h-7 w-1.5 -translate-x-1/2 rounded-full bg-ink shadow-lg"
              style={{ left: `${roll}%` }}
            />
          ) : null}
        </div>

        <input
          type="range"
          min={1}
          max={98}
          step={0.01}
          value={target}
          disabled={busy}
          onChange={(event) => setInput({ ...input, target: Number(event.target.value), direction })}
          className="mt-3 w-full accent-coral"
          aria-label="Target number"
        />

        <div className="mt-1 flex justify-between text-xs font-bold text-ink-faint">
          <span>0</span>
          <span>50</span>
          <span>100</span>
        </div>
      </div>

      <div className="grid grid-cols-3 gap-3">
        <button
          type="button"
          disabled={busy}
          onClick={() =>
            setInput({ ...input, target, direction: direction === "under" ? "over" : "under" })
          }
          className="rounded-xl border border-line bg-mist px-3 py-3 font-bold text-ink transition-colors hover:border-line-strong disabled:opacity-50"
        >
          <span className="tnum inline-flex flex-wrap items-center justify-center gap-1.5">
            Roll {direction} {target.toFixed(2)} <Icon name="swap" size={16} />
          </span>
        </button>

        <div className="rounded-xl border border-line bg-sand/40 px-3 py-2 text-center">
          <p className="text-[11px] font-bold uppercase tracking-wider text-ink-faint">Win chance</p>
          <p className="tnum text-lg font-black text-ink">{chance.toFixed(2)}%</p>
        </div>

        <div className="rounded-xl border border-line bg-sand/40 px-3 py-2 text-center">
          <p className="text-[11px] font-bold uppercase tracking-wider text-ink-faint">Payout</p>
          <p className="tnum text-lg font-black text-sunshine-deep">{payout.toFixed(2)}×</p>
        </div>
      </div>
    </div>
  );
}

/* ------------------------------------------------------------- the drawing */

/** From above, on the player's side, and a little to the left. */
const LIGHT = [-0.36, 0.28, 0.89];

export function drawDice(ctx: CanvasRenderingContext2D, poses: Pose[], unit: number) {
  const px = (x: number) => x * unit;
  const py = (y: number, z: number) => (0.75 + y * COS - z * SIN) * unit;
  const paints = [color("coral"), color("sunshine"), color("sea"), color("grass")];
  const family = getComputedStyle(ctx.canvas).fontFamily;

  for (const { x, y, z } of poses) {
    // Softer and further away the higher the die is.
    const up = Math.max(0, z - 0.9);
    const size = unit * (1.05 + up * 0.12);
    const cx = px(x + 0.16 + up * 0.35);
    const cy = py(y + 0.1, 0);
    const shade = ctx.createRadialGradient(cx, cy, size * 0.45, cx, cy, size * 1.25);
    shade.addColorStop(0, `rgba(0,0,0,${Math.max(0.12, 0.5 - up * 0.14)})`);
    shade.addColorStop(1, "rgba(0,0,0,0)");
    ctx.save();
    ctx.translate(0, cy * (1 - COS));
    ctx.scale(1, COS);
    ctx.fillStyle = shade;
    ctx.beginPath();
    ctx.arc(cx, cy, size * 1.25, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

  const nearLast = poses.map((_, die) => die).sort((a, b) => poses[a].y + poses[a].z - poses[b].y - poses[b].z);
  for (const die of nearLast) {
    const { x, y, z, turn } = poses[die];
    ctx.lineJoin = "round";

    SIDES.forEach((side, digit) => {
      const normal = apply(turn, side.normal);
      const facing = normal[1] * SIN + normal[2] * COS;
      if (facing <= 0.01) return;

      ctx.beginPath();
      for (const corner of side.corners) {
        const [a, b, c] = apply(turn, corner);
        ctx.lineTo(px(x + a), py(y + b, z + c));
      }
      ctx.closePath();
      ctx.fillStyle = ctx.strokeStyle = paints[die];
      ctx.lineWidth = unit * 0.07;
      ctx.stroke(); // Rounds the corners off.
      ctx.fill();
      const light = normal[0] * LIGHT[0] + normal[1] * LIGHT[1] + normal[2] * LIGHT[2];
      ctx.fillStyle = light > 0.72 ? `rgba(255,255,255,${(light - 0.72) * 0.5})` : `rgba(20,10,40,${(0.72 - light) * 0.5})`;
      ctx.fill();
      ctx.strokeStyle = "rgba(255,255,255,.28)";
      ctx.lineWidth = Math.max(1, unit * 0.018);
      ctx.stroke();

      if (facing < 0.25) return;
      const [mx, my, mz] = apply(turn, side.middle);
      const right = apply(turn, side.right);
      const up = apply(turn, side.up);
      const text = LABELS[die](digit);
      ctx.save();
      ctx.transform(
        right[0],
        right[1] * COS - right[2] * SIN,
        -up[0],
        -(up[1] * COS - up[2] * SIN),
        px(x + mx),
        py(y + my, z + mz),
      );
      ctx.font = `900 ${unit * [0.62, 0.52, 0.46][text.length - 1]}px ${family}`;
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillStyle = "white";
      ctx.strokeStyle = "rgba(20,10,40,.35)";
      ctx.lineWidth = unit * 0.05;
      ctx.strokeText(text, 0, 0);
      ctx.fillText(text, 0, 0);
      ctx.restore();
    });
  }
}
