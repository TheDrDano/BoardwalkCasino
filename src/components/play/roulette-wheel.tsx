"use client";

import { useEffect, useRef, useState } from "react";

import { cn } from "@/lib/utils";
import { pocketColor, WHEEL_ORDER } from "@shared/roulette.mjs";

/**
 * The wheel. It turns one way while the ball runs the other way round the rim, slows down and
 * drops into the winning pocket.
 *
 * The server has already decided the pocket. Nothing here can change it: if the animation is
 * skipped or the tab is in the background, the result is the same.
 */

const SLICE = 360 / WHEEL_ORDER.length;
const WHEEL_TURNS = 3;
const BALL_TURNS = 8;

/** Ball distance from the centre, as a share of the radius. */
const RIM = 0.95;
const POCKET = 0.63;

const FILL = {
  green: "var(--color-table-green)",
  red: "var(--color-table-red)",
  black: "var(--color-table-black)",
};

export type Spin = {
  /** Different for every spin. The same number can win twice in a row. */
  id: string;
  pocket: number;
  durationMs: number;
};

/** SVG coordinates on a 200x200 wheel. Zero degrees is straight up, and angles run clockwise. */
function at(degrees: number, radius: number): [number, number] {
  const radians = ((degrees - 90) * Math.PI) / 180;
  return [100 + Math.cos(radians) * radius, 100 + Math.sin(radians) * radius];
}

const f = (n: number) => n.toFixed(2);

function slicePath(index: number): string {
  const from = index * SLICE;
  const [x1, y1] = at(from, 96);
  const [x2, y2] = at(from + SLICE, 96);
  const [x3, y3] = at(from + SLICE, 52);
  const [x4, y4] = at(from, 52);
  return `M${f(x1)} ${f(y1)}A96 96 0 0 1 ${f(x2)} ${f(y2)}L${f(x3)} ${f(y3)}A52 52 0 0 0 ${f(x4)} ${f(y4)}Z`;
}

export function RouletteWheel({
  spin,
  size = 300,
  idleLabel = "Place your bets",
}: {
  /** The current or last spin, or null before the first one. */
  spin: Spin | null;
  size?: number;
  idleLabel?: string;
}) {
  const [wheel, setWheel] = useState(0);
  const [ball, setBall] = useState({ angle: 0, radius: RIM });
  const [landed, setLanded] = useState<string | null>(null);

  // Angles only ever grow (the wheel) or shrink (the ball), so each spin carries on from where
  // the last one stopped instead of jumping back.
  const angles = useRef({ wheel: 0, ball: 0 });

  useEffect(() => {
    if (!spin) return;

    const wheelTo = angles.current.wheel + 360 * WHEEL_TURNS + Math.random() * 360;
    // The middle of the pocket, not its edge.
    const pocketAt = wheelTo + (WHEEL_ORDER.indexOf(spin.pocket) + 0.5) * SLICE;
    const back = (((angles.current.ball - pocketAt) % 360) + 360) % 360;
    const ballTo = angles.current.ball - back - 360 * BALL_TURNS;
    angles.current = { wheel: wheelTo, ball: ballTo };

    setWheel(wheelTo);
    setBall({ angle: ballTo, radius: RIM });

    const drop = setTimeout(
      () => setBall((current) => ({ ...current, radius: POCKET })),
      spin.durationMs * 0.6,
    );
    const done = setTimeout(() => setLanded(spin.id), spin.durationMs);
    return () => {
      clearTimeout(drop);
      clearTimeout(done);
    };
    // Keyed on the id alone: a new object for the same spin must not start it again.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [spin?.id]);

  const rolling = spin !== null && landed !== spin.id;
  const duration = spin?.durationMs ?? 0;

  return (
    <div className="relative mx-auto shrink-0" style={{ width: size, height: size }}>
      <div className="felt-rail absolute inset-0 rounded-full" />

      <svg
        viewBox="0 0 200 200"
        className="absolute inset-[3%] h-[94%] w-[94%]"
        style={{
          transform: `rotate(${wheel}deg)`,
          transition: `transform ${duration}ms cubic-bezier(0.15, 0.6, 0.2, 1)`,
        }}
        aria-hidden
      >
        <circle cx="100" cy="100" r="100" fill="var(--color-table-green-deep)" />
        {WHEEL_ORDER.map((number, index) => {
          const [x, y] = at((index + 0.5) * SLICE, 85);
          return (
            <g key={number}>
              <path
                d={slicePath(index)}
                fill={FILL[pocketColor(number)]}
                stroke="var(--color-sunshine)"
                strokeWidth="0.7"
              />
              <text
                x={x}
                y={y}
                fill="white"
                fontSize="9.5"
                fontWeight="800"
                textAnchor="middle"
                dominantBaseline="central"
                transform={`rotate(${f((index + 0.5) * SLICE)} ${f(x)} ${f(y)})`}
              >
                {number}
              </text>
            </g>
          );
        })}
        <circle cx="100" cy="100" r="74" fill="none" stroke="rgba(0,0,0,.28)" strokeWidth="0.8" />
        <circle cx="100" cy="100" r="52" fill="var(--color-sunshine-deep)" />
      </svg>

      {/* The ball rides on a rotating layer, which is what makes its path a circle. */}
      {spin ? (
        <div
          className="pointer-events-none absolute inset-[3%]"
          data-testid="roulette-ball"
          style={{
            transform: `rotate(${ball.angle}deg)`,
            transition: `transform ${duration}ms cubic-bezier(0.12, 0.55, 0.18, 1)`,
          }}
        >
          <span
            className="absolute left-1/2 h-[5.5%] w-[5.5%] -translate-x-1/2 -translate-y-1/2 rounded-full bg-white shadow-md ring-1 ring-black/30"
            style={{
              top: `${50 - ball.radius * 50}%`,
              transition: `top ${ball.radius === RIM ? 200 : duration * 0.34}ms cubic-bezier(0.5, 0, 0.6, 1.4)`,
            }}
          />
        </div>
      ) : null}

      <div
        className="absolute inset-[27%] flex items-center justify-center rounded-full border-4 border-sunshine-deep bg-paper text-center shadow-inner"
        role="status"
        aria-live="polite"
      >
        {spin && !rolling ? (
          <span
            key={spin.id}
            className={cn(
              "tnum animate-pop flex aspect-square w-[62%] items-center justify-center rounded-full text-3xl font-black text-white",
              {
                green: "bg-table-green",
                red: "bg-table-red",
                black: "bg-table-black",
              }[pocketColor(spin.pocket)],
            )}
          >
            {spin.pocket}
          </span>
        ) : (
          <span className="px-2 text-[11px] font-black uppercase leading-tight tracking-wide text-ink-faint">
            {rolling ? "No more bets" : idleLabel}
          </span>
        )}
      </div>
    </div>
  );
}
