"use client";

import { useEffect, useRef, useState } from "react";

import { ArtDefs, CoinFace } from "@/components/play/art";
import { COIN_MS, type BoardProps } from "@/components/play/solo-game";
import { usePlayback } from "@/components/play/stage";
import { Button, Multiplier } from "@/components/ui";
import { cn } from "@/lib/utils";

type Side = "heads" | "tails";
type Flip = { result: Side; won: boolean; multiplier: number };

/** Up and down, and then one small bounce. */
const FLIGHT = 0.8;
const HEIGHT = 128;
const TURNS = 5;
/** Half the thickness of the coin, in px. */
const EDGE = 6;

export function CoinflipBoard({ result, round, input, setInput, busy, act }: BoardProps) {
  const side = (input.side as Side) ?? "heads";

  useEffect(() => {
    if (input.side === undefined) setInput({ side: "heads" });
  }, [input.side, setInput]);

  const state = round?.state as { flips: Flip[]; next: number } | undefined;

  // While a streak is open the round carries the flips; once it settles they
  // come back on the result instead.
  const flips = state?.flips ?? (result?.detail.flips as Flip[] | undefined) ?? [];

  // Every toss has its own name. Cashing out isn't one, and neither is coming back to a round
  // that was already going.
  const toss = round
    ? `open ${flips.length}`
    : result?.detail.busted
      ? `lost ${result.betId}`
      : undefined;
  const [landed, setLanded] = useState(toss);
  const flying = toss !== undefined && landed !== toss;
  const seen = flying ? flips.slice(0, -1) : flips;

  const coin = useRef<HTMLDivElement>(null);
  const shadow = useRef<HTMLDivElement>(null);
  const angle = useRef({ from: 0, to: 0, toss: undefined as string | undefined });
  const latest = flips.at(-1)?.result ?? "heads";

  usePlayback(flying ? toss : undefined, COIN_MS, (elapsed) => {
    if (angle.current.toss !== toss) {
      const from = angle.current.to % 360;
      const face = latest === "heads" ? 360 : 180;
      angle.current = { from, to: TURNS * 360 + face, toss };
    }
    const { from, to } = angle.current;
    const u = Math.min(1, elapsed / COIN_MS / FLIGHT);
    const bounce = Math.max(0, elapsed / COIN_MS - FLIGHT) / (1 - FLIGHT);
    const lift = 4 * HEIGHT * u * (1 - u) + 4 * 12 * bounce * (1 - bounce);
    const wobble = Math.sin(bounce * Math.PI * 3) * (1 - bounce) * 9 * (bounce > 0 ? 1 : 0);
    draw(lift, from + (to - from) * u + wobble);
    if (elapsed >= COIN_MS) setLanded(toss);
  });

  function draw(lift: number, turned: number) {
    coin.current!.style.transform = `translateY(${-lift}px) scale(${1 + lift / 480}) rotateX(${turned}deg)`;
    shadow.current!.style.transform = `translate(${lift * 0.18}px, ${lift * 0.12}px) scale(${1 - lift / 330})`;
    shadow.current!.style.opacity = String(0.55 - lift / 420);
  }

  // Coming back to a round shows the side the last toss ended on.
  useEffect(() => {
    if (flying || angle.current.toss) return;
    angle.current.to = latest === "tails" ? 180 : 0;
    draw(0, angle.current.to);
  }, [flying, latest]);

  const locked = busy || flying;
  const streak = seen.filter((flip) => flip.won).length;
  const multiplier = seen.at(-1)?.multiplier ?? 1;

  return (
    <div className="flex min-h-[430px] flex-1 flex-col gap-4">
      <ArtDefs />
      <div className="planks relative flex min-h-[270px] flex-1 flex-col items-center overflow-hidden rounded-3xl p-3">
        <div className="absolute inset-0 z-10 flex items-center justify-center pt-20 perspective-[1100px]">
          <div
            ref={shadow}
            className="absolute h-32 w-32 rounded-full bg-[rgba(30,12,0,0.9)] opacity-55 blur-[7px]"
          />
          <div ref={coin} className="relative h-32 w-32 transform-3d">
            {/* A stack of thin discs is what gives it an edge. */}
            {Array.from({ length: 9 }, (_, slice) => (
              <span
                key={slice}
                className="absolute inset-0 rounded-full"
                style={{
                  transform: `translateZ(${(slice / 8) * EDGE * 2 - EDGE}px)`,
                  background: slice % 2 ? "oklch(0.52 0.12 60)" : "oklch(0.64 0.14 66)",
                }}
              />
            ))}
            <span className="absolute inset-0 backface-hidden" style={{ transform: `translateZ(${EDGE + 0.5}px)` }}>
              <CoinFace side="heads" />
            </span>
            <span
              className="absolute inset-0 backface-hidden"
              style={{ transform: `rotateX(180deg) translateZ(${EDGE + 0.5}px)` }}
            >
              <CoinFace side="tails" />
            </span>
          </div>
        </div>

        <div className="relative flex min-h-9 w-full flex-wrap gap-2 px-1" aria-label="Tosses so far">
          {seen.map((flip, index) => (
            <span
              key={index}
              className={cn("h-9 w-9 rounded-full ring-3", flip.won ? "ring-grass" : "ring-berry")}
              title={flip.result}
            >
              <CoinFace side={flip.result} />
            </span>
          ))}
        </div>
      </div>

      <p className="min-h-9 text-center" role="status">
        {round ? (
          <>
            <Multiplier value={multiplier} className="text-3xl" />
            <span className="ml-2 text-sm font-bold text-ink-faint">streak {streak}</span>
          </>
        ) : result && !flying ? (
          <span className={cn("text-xl font-black", result.detail.busted ? "text-berry" : "text-grass")}>
            {result.detail.busted ? `It was ${latest}` : `Cashed out at ${result.multiplier.toFixed(2)}×`}
          </span>
        ) : null}
      </p>

      <div className="mx-auto min-h-[136px] w-full max-w-sm space-y-3">
        <div className="grid grid-cols-2 gap-2">
          {(["heads", "tails"] as const).map((value) => (
            <button
              key={value}
              type="button"
              disabled={locked}
              onClick={() => (round ? act({ action: "flip", side: value }) : setInput({ side: value }))}
              className={cn(
                "flex items-center justify-center gap-2.5 rounded-xl border-2 py-2.5 font-black capitalize transition-colors disabled:opacity-50",
                !round && side === value
                  ? "border-sunshine bg-sunshine-wash text-ink"
                  : "border-line bg-paper text-ink enabled:hover:border-line-strong",
              )}
            >
              <span className="h-8 w-8">
                <CoinFace side={value} />
              </span>
              {value}
            </button>
          ))}
        </div>
        {round ? (
          <>
            <Button
              variant="cash"
              className="w-full py-3"
              disabled={locked}
              onClick={() => act({ action: "cashout" })}
            >
              Cash out {multiplier.toFixed(2)}×
            </Button>
            <p className="text-center text-xs text-ink-faint">
              Pick a side for the next toss. It pays{" "}
              <span className="tnum font-bold text-sunshine-deep">{(state?.next ?? 1.98).toFixed(2)}×</span>
            </p>
          </>
        ) : null}
      </div>
    </div>
  );
}
