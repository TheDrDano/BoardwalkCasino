"use client";

import { useEffect, useRef, useState } from "react";

import { cn } from "@/lib/utils";

/**
 * The wheel, with a ball that actually rolls.
 *
 * ============================================================================
 * THE WHEEL AND THE BALL TURN IN OPPOSITE DIRECTIONS. THAT IS THE WHOLE TRICK.
 * ============================================================================
 *
 * A real roulette wheel spins one way and the croupier releases the ball the
 * other way around the rim. The ball then loses speed, drops off the track, and
 * settles into a pocket that is itself still moving. Spinning only the wheel and
 * parking a marker on the winning number — which is what most web roulette does
 * — reads as a slideshow, because nothing is ever *chasing* anything.
 *
 * So: the wheel rotates clockwise at a constant rate, the ball counter-rotates
 * faster and decelerates, and in the last phase it drops from the outer track to
 * the pocket ring. The landing angle is computed so that when both finish, the
 * ball is sitting over the winning pocket — which the SERVER decided before any
 * of this started.
 *
 * ============================================================================
 * THE ANIMATION NEVER DECIDES ANYTHING.
 * ============================================================================
 *
 * `pocket` is handed in already settled. Everything here is presentation, and if
 * the animation is interrupted, skipped, or the tab is backgrounded, the result
 * is unchanged. That separation is why the reduced-motion path below can simply
 * show the answer.
 */

/** The physical order of pockets on a European wheel, clockwise from zero. */
export const WHEEL_ORDER = [
  0, 32, 15, 19, 4, 21, 2, 25, 17, 34, 6, 27, 13, 36, 11, 30, 8, 23, 10, 5, 24, 16, 33, 1, 20, 14,
  31, 9, 22, 18, 29, 7, 28, 12, 35, 3, 26,
];

const RED = new Set([1, 3, 5, 7, 9, 12, 14, 16, 18, 19, 21, 23, 25, 27, 30, 32, 34, 36]);

const SLICE = 360 / WHEEL_ORDER.length;

export function pocketColor(pocket: number) {
  return pocket === 0 ? "green" : RED.has(pocket) ? "red" : "black";
}

export function RouletteWheel({
  pocket,
  spinning,
  durationMs = 8_000,
  size = 300,
}: {
  /** The winning pocket, or null while betting. Decided by the server. */
  pocket: number | null;
  /** True from the moment the spin starts until the result is shown. */
  spinning: boolean;
  durationMs?: number;
  size?: number;
}) {
  const [wheelAngle, setWheelAngle] = useState(0);
  const [ballAngle, setBallAngle] = useState(0);
  const [ballRadius, setBallRadius] = useState(0.86);
  const [settled, setSettled] = useState(false);

  // Kept across spins so the wheel carries on from where it stopped rather than
  // snapping back to zero — a wheel that resets between rounds looks broken.
  const wheelRef = useRef(0);
  const reduced = useRef(false);

  useEffect(() => {
    reduced.current =
      typeof window !== "undefined" &&
      window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  }, []);

  useEffect(() => {
    if (!spinning || pocket === null) return;

    setSettled(false);

    // Where the pocket sits on the wheel, measured clockwise from the top.
    const pocketIndex = WHEEL_ORDER.indexOf(pocket);
    const pocketAngle = pocketIndex * SLICE;

    if (reduced.current) {
      // Reduced motion: no travel, just place both on the answer. The round is
      // unaffected — the animation was never load-bearing.
      setWheelAngle(0);
      setBallAngle(-pocketAngle);
      setBallRadius(0.62);
      setSettled(true);
      return;
    }

    // The wheel keeps turning clockwise through several revolutions.
    const wheelTurns = 4;
    const wheelEnd = wheelRef.current + 360 * wheelTurns;
    wheelRef.current = wheelEnd;
    setWheelAngle(wheelEnd);

    // The ball goes the OTHER way, faster, and must finish over the pocket.
    // Its final on-screen angle is the pocket's angle plus wherever the wheel
    // ended up, negated for the opposite direction.
    const ballTurns = 7;
    setBallAngle(-(360 * ballTurns) + (wheelEnd % 360) + pocketAngle);

    // Drop from the outer track into the pocket ring for the last third.
    const drop = setTimeout(() => setBallRadius(0.62), durationMs * 0.62);
    const done = setTimeout(() => setSettled(true), durationMs);

    return () => {
      clearTimeout(drop);
      clearTimeout(done);
    };
  }, [spinning, pocket, durationMs]);

  const showResult = settled && pocket !== null;

  return (
    <div className="relative mx-auto" style={{ width: size, height: size }}>
      {/* ------------------------------------------------------ the wheel */}
      <div
        className="absolute inset-0 rounded-full border-[6px] border-sunshine-deep shadow-xl"
        style={{
          transform: `rotate(${wheelAngle}deg)`,
          transition: spinning
            ? `transform ${durationMs}ms cubic-bezier(0.12, 0.62, 0.16, 1)`
            : "none",
          background: `conic-gradient(${WHEEL_ORDER.map((number, index) => {
            const color =
              number === 0
                ? "oklch(0.432 0.108 155)"
                : RED.has(number)
                  ? "oklch(0.522 0.208 27)"
                  : "oklch(0.268 0.026 268)";
            return `${color} ${index * SLICE}deg ${(index + 1) * SLICE}deg`;
          }).join(", ")})`,
        }}
      >
        {/* Pocket frets, so the ring reads as separated pockets rather than a
            smooth colour wheel. */}
        {WHEEL_ORDER.map((_, index) => (
          <span
            key={index}
            className="absolute left-1/2 top-0 h-[18%] w-px origin-bottom bg-sunshine-deep/50"
            style={{ transform: `rotate(${index * SLICE}deg)`, transformOrigin: `0 ${size / 2}px` }}
          />
        ))}
      </div>

      {/* ------------------------------------------------------- the ball */}
      {/* Rotating the CONTAINER and offsetting the ball inside it is what makes
          the ball travel a circular path; animating x/y directly would need
          per-frame trigonometry and a JS loop. */}
      <div
        className="pointer-events-none absolute inset-0"
        style={{
          transform: `rotate(${ballAngle}deg)`,
          transition: spinning
            ? `transform ${durationMs}ms cubic-bezier(0.08, 0.55, 0.15, 1)`
            : "none",
        }}
      >
        <span
          className="absolute left-1/2 rounded-full bg-white shadow-md ring-1 ring-black/20"
          style={{
            width: size * 0.055,
            height: size * 0.055,
            marginLeft: -(size * 0.0275),
            top: `${((1 - ballRadius) / 2) * 100}%`,
            transition: `top ${durationMs * 0.38}ms cubic-bezier(0.4, 0, 0.6, 1)`,
          }}
        />
      </div>

      {/* ------------------------------------------------------- the hub */}
      <div className="absolute inset-[28%] flex items-center justify-center rounded-full border-4 border-sunshine-deep bg-paper shadow-inner">
        {showResult ? (
          <span
            className={cn(
              "tnum animate-pop flex h-14 w-14 items-center justify-center rounded-full text-2xl font-black text-white",
              pocketColor(pocket) === "green"
                ? "bg-table-green"
                : pocketColor(pocket) === "red"
                  ? "bg-table-red"
                  : "bg-table-black",
            )}
          >
            {pocket}
          </span>
        ) : (
          <span className="text-xs font-black uppercase tracking-widest text-ink-faint">
            {spinning ? "rolling" : "place bets"}
          </span>
        )}
      </div>

      {/* The marker the ball settles under. */}
      <div className="absolute left-1/2 top-[-6px] h-5 w-3 -translate-x-1/2 rounded-b bg-ink shadow" />
    </div>
  );
}
