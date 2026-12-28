"use client";

import { useRef, useState } from "react";

import { HUB, IDLE, RING, ROTOR, spinTo, STUD_RADIUS, STUDS, TRACK, BALL, type Spinning } from "@/components/play/physics/roulette";
import { usePlayback } from "@/components/play/stage";
import { cn } from "@/lib/utils";
import { pocketColor, WHEEL_ORDER } from "@shared/roulette.mjs";

/**
 * The wheel. The bowl stands still, and the wheel turns in it one way while the ball runs the
 * other way. See physics/roulette.ts for how the ball moves. Between spins the wheel goes on
 * turning, with the last ball in its pocket.
 *
 * The server has already decided the pocket. Nothing here can change it: if the animation is
 * skipped or the tab is in the background, the result is the same.
 */

const SLICE = 360 / WHEEL_ORDER.length;

/** Someone can come in halfway through a live spin. They see the last part of one this long. */
const SHORTEST_MS = 6_500;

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

/** Zero degrees is straight up, and angles run clockwise. */
function at(degrees: number, radius: number): [number, number] {
  const radians = (degrees * Math.PI) / 180;
  return [Math.sin(radians) * radius, -Math.cos(radians) * radius];
}

const f = (n: number) => n.toFixed(2);

function slicePath(index: number, outer: number, inner: number): string {
  const from = index * SLICE;
  const [x1, y1] = at(from, outer);
  const [x2, y2] = at(from + SLICE, outer);
  const [x3, y3] = at(from + SLICE, inner);
  const [x4, y4] = at(from, inner);
  return `M${f(x1)} ${f(y1)}A${outer} ${outer} 0 0 1 ${f(x2)} ${f(y2)}L${f(x3)} ${f(y3)}A${inner} ${inner} 0 0 0 ${f(x4)} ${f(y4)}Z`;
}

export function RouletteWheel({
  spin,
  className,
  idleLabel = "Place your bets",
  parked = false,
}: {
  /** The current or last spin, or null before the first one. */
  spin: Spin | null;
  /** Its width. It's as high as it is wide. */
  className: string;
  idleLabel?: string;
  /** For a picture of a wheel. */
  parked?: boolean;
}) {
  const [landed, setLanded] = useState<string | null>(null);
  const rotor = useRef<SVGSVGElement>(null);
  const ball = useRef<SVGGElement>(null);
  const shadow = useRef<SVGCircleElement>(null);
  const run = useRef<{ id: string; motion: Spinning | null; from: number } | null>(null);
  /** How far the wheel is turned, and how quickly it turns. A new spin goes on from here. */
  const turned = useRef(0);
  const speed = useRef(IDLE);

  const duration = spin?.durationMs ?? 0;
  const whole = Math.max(duration, SHORTEST_MS);

  const id = spin?.id ?? "waiting";

  usePlayback(
    parked ? undefined : id,
    Infinity,
    (elapsed) => {
      if (run.current?.id !== id) {
        const motion = spin
          ? spinTo(WHEEL_ORDER.indexOf(spin.pocket), turned.current, speed.current, whole / 1000)
          : null;
        run.current = { id, motion, from: turned.current };
      }
      const { motion, from } = run.current!;
      const time = (whole - duration + elapsed) / 1000;
      const wheelAt = (at: number) => (motion ? motion.wheelAt(at) : from + IDLE * at);
      turned.current = wheelAt(time);
      speed.current = (wheelAt(time + 0.01) - turned.current) / 0.01;
      rotor.current!.style.transform = `rotate(${turned.current}rad)`;
      if (!spin || !motion) {
        ball.current!.style.visibility = "hidden";
        return;
      }

      const spot = motion.ballAt(time);
      const x = Math.sin(spot.angle) * spot.radius;
      const y = -Math.cos(spot.angle) * spot.radius;
      ball.current!.style.visibility = "visible";
      // Closer to you is larger and further from its shadow.
      ball.current!.setAttribute("transform", `translate(${f(x)} ${f(y)}) scale(${f(1 + spot.lift * 0.025)})`);
      shadow.current!.setAttribute("cx", f(1 + spot.lift * 0.35));
      shadow.current!.setAttribute("cy", f(1.4 + spot.lift * 0.5));
      if (elapsed >= duration && landed !== spin.id) setLanded(spin.id);
    },
    duration,
  );

  const rolling = spin !== null && landed !== spin.id;

  return (
    <div className={cn("relative mx-auto aspect-square shrink-0", className)}>
      {/* The bowl: the rail, the track the ball runs in, and the slope with its studs. */}
      <svg viewBox="-104 -104 208 208" className="absolute inset-0 h-full w-full drop-shadow-lg" aria-hidden>
        <defs>
          <radialGradient id="bowl" cx="0" cy="0" r="104" gradientUnits="userSpaceOnUse">
            <stop offset="0.76" stopColor="oklch(0.36 0.07 48)" />
            <stop offset="0.85" stopColor="oklch(0.5 0.09 54)" />
            <stop offset="0.865" stopColor="oklch(0.33 0.06 46)" />
            <stop offset="0.93" stopColor="oklch(0.44 0.08 50)" />
            <stop offset="0.94" stopColor="oklch(0.62 0.1 62)" />
            <stop offset="1" stopColor="oklch(0.42 0.08 50)" />
          </radialGradient>
        </defs>
        <circle r="104" fill="url(#bowl)" />
        <circle r={TRACK + BALL + 1.4} fill="none" stroke="var(--color-sunshine)" strokeWidth="0.8" />
        {Array.from({ length: STUDS }, (_, stud) => {
          const degrees = ((stud + 0.5) * 360) / STUDS;
          const [x, y] = at(degrees, STUD_RADIUS);
          return (
            <path
              key={stud}
              d="M0 -3L1.5 0L0 3L-1.5 0Z"
              fill="var(--color-sunshine)"
              stroke="rgba(0,0,0,.45)"
              strokeWidth="0.4"
              transform={`translate(${f(x)} ${f(y)}) rotate(${f(degrees + (stud % 2) * 90)})`}
            />
          );
        })}
      </svg>

      {/* Round, because the corners of a square that turns stick out and make the page wider. */}
      <div className="absolute inset-0 overflow-hidden rounded-full">
      <svg
        ref={rotor}
        viewBox="-104 -104 208 208"
        className="h-full w-full will-change-transform"
        aria-hidden
      >
        <circle r={ROTOR + 0.8} fill="var(--color-sunshine-deep)" />
        {WHEEL_ORDER.map((number, index) => {
          const [x, y] = at((index + 0.5) * SLICE, (ROTOR + RING) / 2);
          const fill = FILL[pocketColor(number)];
          return (
            <g key={number}>
              <path d={slicePath(index, ROTOR, RING)} fill={fill} stroke="var(--color-sunshine)" strokeWidth="0.5" />
              <path d={slicePath(index, RING, HUB)} fill={fill} />
              <path d={slicePath(index, RING, HUB)} fill="rgba(0,0,0,.3)" stroke="var(--color-sunshine)" strokeWidth="0.9" />
              <text
                // Rounded, or the page and the browser disagree on the last digit.
                x={f(x)}
                y={f(y)}
                fill="white"
                fontSize="9.2"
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
        <circle r={HUB} fill="var(--color-sunshine-deep)" />
      </svg>
      </div>

      <svg
        viewBox="-104 -104 208 208"
        className="pointer-events-none absolute inset-0 h-full w-full"
        data-testid="roulette-ball"
        aria-hidden
      >
        <defs>
          <radialGradient id="ivory" cx="0.36" cy="0.3" r="0.75">
            <stop offset="0" stopColor="white" />
            <stop offset="0.6" stopColor="oklch(0.94 0.01 84)" />
            <stop offset="1" stopColor="oklch(0.68 0.02 84)" />
          </radialGradient>
        </defs>
        <g ref={ball} style={{ visibility: "hidden" }}>
          <circle ref={shadow} r={BALL} fill="rgba(0,0,0,.4)" />
          <circle r={BALL} fill="url(#ivory)" />
        </g>
      </svg>

      <div
        className="absolute inset-[29.5%] flex items-center justify-center rounded-full border-4 border-sunshine-deep bg-paper text-center shadow-inner"
        role="status"
        aria-live="polite"
      >
        {spin && !rolling ? (
          <span
            key={spin.id}
            className={cn(
              "tnum animate-pop flex aspect-square w-[68%] items-center justify-center rounded-full text-3xl font-black text-white",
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
          <span className="px-2 text-xs font-black leading-tight text-ink-soft">
            {rolling ? "No more bets" : idleLabel}
          </span>
        )}
      </div>
    </div>
  );
}
