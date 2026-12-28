"use client";

import { useEffect, useRef, type ReactNode } from "react";

import { CoinFace, Gem, SeaMine, SlotSymbol } from "@/components/play/art";
import { ChipStack } from "@/components/live/chip-stack";
import { drawDice } from "@/components/play/boards/dice";
import { drawBurst, drawDay, drawNight, drawRocket, PIER } from "@/components/play/night";
import { lyingDice } from "@/components/play/physics/dice";
import { RouletteWheel } from "@/components/play/roulette-wheel";
import { useStage, type Paint } from "@/components/play/stage";
import { PlayingCard } from "@/components/ui";
import { useMotion } from "@/lib/motion";
import { useTheme } from "@/lib/theme";
import { cn } from "@/lib/utils";

/** The pier behind the title of a page. At night there's a firework now and then. */
export function PierScene({ fireworks = false }: { fireworks?: boolean }) {
  const night = useTheme() === "night";
  const moving = useMotion();
  const bursts = useRef<Array<{ x: number; y: number; at: number; size: number }>>([]);
  const { canvas, repaint } = useStage((ctx, w, h) => {
    const now = performance.now();
    // Next to the words when there is room for it, and otherwise below them.
    const wheel = w > 900 ? 0.58 : 0.24;
    if (!night) return drawDay(ctx, w, h, now, wheel);
    drawNight(ctx, w, h, now, 0, wheel);
    for (const burst of bursts.current) {
      const rise = (now - burst.at) / 900;
      const x = burst.x * w;
      if (rise < 1) {
        const y = h * PIER - (h * PIER - burst.y * h) * (1 - (1 - Math.max(0, rise)) ** 2);
        drawRocket(ctx, x, y, -Math.PI / 2, Math.min(0.7, h / 620), now);
      } else {
        drawBurst(ctx, x, burst.y * h, now - burst.at - 900, burst.size * h, burst.at % 1000);
      }
    }
  });

  useEffect(() => {
    if (moving !== "full") return;
    let request = 0;
    let seen = false;
    let last = 0;
    let next = performance.now() + 900;
    const frame = (now: number) => {
      if (fireworks && night && now > next) {
        next = now + 2_600 + Math.random() * 2_600;
        bursts.current.push({ x: 0.5 + Math.random() * 0.4, y: 0.18 + Math.random() * 0.24, at: now, size: 0.24 + Math.random() * 0.14 });
      }
      bursts.current = bursts.current.filter((burst) => now - burst.at < 3_000);
      // The water and the wheel move slowly, so without a firework a few frames a second will do.
      if (bursts.current.length > 0 || now - last > 90) {
        last = now;
        repaint();
      }
      request = requestAnimationFrame(frame);
    };
    const observer = new IntersectionObserver(([entry]) => {
      if (entry.isIntersecting === seen) return;
      seen = entry.isIntersecting;
      cancelAnimationFrame(request);
      if (seen) request = requestAnimationFrame(frame);
    });
    observer.observe(canvas.current!);
    return () => {
      observer.disconnect();
      cancelAnimationFrame(request);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [moving, night, fireworks]);

  return <canvas ref={canvas} className="absolute inset-0 h-full w-full" aria-hidden />;
}

/* ------------------------------------------------------- one for each tile */

function Drawn({ paint }: { paint: Paint }) {
  const { canvas } = useStage(paint);
  return <canvas ref={canvas} className="absolute inset-0 h-full w-full" />;
}

const Cloth = ({ children }: { children: ReactNode }) => (
  <div data-felt className="felt-surface group/felt absolute inset-0 flex items-center justify-center">
    {children}
  </div>
);

/** Cards held in a hand. */
function Fan({ cards, className }: { cards: number[]; className?: string }) {
  const middle = (cards.length - 1) / 2;
  return (
    <div className={cn("flex translate-y-2", className)}>
      {cards.map((card, index) => (
        <div
          key={card}
          className="-mx-2.5"
          style={{ transform: `translateY(${(index - middle) ** 2 * 3}px) rotate(${(index - middle) * 9}deg)` }}
        >
          <PlayingCard card={card} />
        </div>
      ))}
    </div>
  );
}

const night: (rocket: boolean) => Paint = (rocket) => (ctx, w, h) => {
  drawNight(ctx, w, h, 4_000);
  if (rocket) {
    ctx.strokeStyle = "rgba(255,196,110,.6)";
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.moveTo(w * 0.32, h * PIER);
    ctx.quadraticCurveTo(w * 0.52, h * 0.78, w * 0.62, h * 0.42);
    ctx.stroke();
    drawRocket(ctx, w * 0.64, h * 0.34, -1.15, 0.8, 100);
  } else {
    drawBurst(ctx, w * 0.56, h * 0.4, 430, h * 0.42, 3);
    ctx.setLineDash([6, 6]);
    ctx.strokeStyle = "rgba(255,255,255,.7)";
    ctx.beginPath();
    ctx.moveTo(0, h * 0.52);
    ctx.lineTo(w, h * 0.52);
    ctx.stroke();
    ctx.setLineDash([]);
  }
};

const wheel = (
  <Cloth>
    <div className="absolute left-1/2 top-3 w-60 -translate-x-1/2">
      <RouletteWheel spin={null} className="w-60" idleLabel="" parked />
    </div>
  </Cloth>
);

const PICTURES: Record<string, ReactNode> = {
  crash: <Drawn paint={night(true)} />,
  limbo: <Drawn paint={night(false)} />,
  roulette: wheel,
  "live-roulette": wheel,
  dice: (
    <Cloth>
      <Drawn
        paint={(ctx, w, h) => {
          const unit = Math.min(w / 5.4, h / 2.9);
          ctx.translate(0, (h - unit * 2.9) / 2);
          const middle = w / unit / 2;
          const dice = lyingDice([7, 7], 10, 2.2).map((die, index) => ({ ...die, x: middle + (index - 0.5) * 2.5 }));
          drawDice(ctx, dice, unit);
        }}
      />
    </Cloth>
  ),
  plinko: (
    <svg viewBox="0 0 240 112" preserveAspectRatio="xMidYMid slice" className="absolute inset-0 h-full w-full bg-linear-to-b from-sea-deep to-navy">
      {Array.from({ length: 6 }, (_, row) =>
        Array.from({ length: row + 5 }, (_, peg) => (
          <circle key={`${row}:${peg}`} cx={120 + (peg - (row + 4) / 2) * 24} cy={10 + row * 14.5} r="2.6" fill="white" opacity="0.9" />
        )),
      )}
      {["berry", "coral", "sunshine", "sea", "sunshine", "coral", "berry"].map((name, slot) => (
        <rect key={slot} x={36.5 + slot * 24} y="94" width="22" height="14" rx="3.5" fill={`var(--color-${name})`} />
      ))}
      <path d="M96 12Q108 0 112 26Q118 12 124 40" stroke="var(--color-sunshine)" strokeWidth="2.5" fill="none" strokeDasharray="1 5" strokeLinecap="round" />
      <circle cx="125" cy="45" r="7" fill="var(--color-coral)" />
      <circle cx="122.5" cy="42.5" r="2.2" fill="white" />
    </svg>
  ),
  mines: (
    <div className="absolute inset-0 flex items-center justify-center bg-[oklch(0.79_0.075_78)]">
      <div className="grid w-max shrink-0 grid-cols-5 gap-1.5">
        {["", "gem", "", "", "gem", "", "", "mine", "gem", ""].map((what, tile) => (
          <span key={tile} className={cn("relative h-12 w-12 rounded-lg", what ? "sand-hole" : "sand-heap")}>
            {what ? (
              <svg viewBox="0 0 100 100" className="absolute inset-[13%]">
                {what === "gem" ? <Gem /> : <SeaMine />}
              </svg>
            ) : null}
          </span>
        ))}
      </div>
    </div>
  ),
  slots: (
    <div className="cabinet absolute inset-0 flex justify-center gap-1.5 px-5 py-4">
      {[1, 1, 1].map((symbol, reel) => (
        <span key={reel} className="reel relative flex w-20 items-center justify-center overflow-hidden">
          <SlotSymbol symbol={symbol} className="w-[82%]" />
        </span>
      ))}
    </div>
  ),
  coinflip: (
    <div className="planks absolute inset-0 flex items-center justify-center gap-4">
      {(["heads", "tails"] as const).map((side) => (
        <span key={side} className={cn("h-[84px] w-[84px] rounded-full shadow-[0_6px_10px_rgba(30,12,0,.6)]", side === "heads" ? "-rotate-12" : "rotate-12")}>
          <CoinFace side={side} />
        </span>
      ))}
    </div>
  ),
  hilo: (
    <Cloth>
      <Fan cards={[7]} />
      <span className="mx-5 flex flex-col items-center text-3xl font-black leading-none text-sunshine">
        <span>▲</span>
        <span className="text-coral">▼</span>
      </span>
      <div className="translate-y-2">
        <PlayingCard card={0} hidden />
      </div>
    </Cloth>
  ),
  "ride-the-bus": <Cloth><Fan cards={[13 + 4, 26 + 9, 39 + 5, 11]} className="scale-[0.8] sm:scale-90" /></Cloth>,
  blackjack: <Cloth><Fan cards={[12, 13 + 9]} /><ChipStack credits={1_625} showAmount={false} size={44} className="ml-6 translate-y-3" /></Cloth>,
  "live-blackjack": <Cloth><Fan cards={[39 + 12, 26 + 11]} /><ChipStack credits={6_130} showAmount={false} size={44} className="ml-6 translate-y-3" /></Cloth>,
  baccarat: <Cloth><div className="flex scale-[0.72] sm:scale-90"><Fan cards={[13 + 7, 11]} className="mr-7" /><Fan cards={[26 + 5, 39 + 10]} /></div></Cloth>,
  "video-poker": <Cloth><Fan cards={[13 + 8, 13 + 9, 13 + 10, 13 + 11, 13 + 12]} className="scale-[0.72] sm:scale-[0.8]" /></Cloth>,
  holdem: <Cloth><Fan cards={[12, 13 + 12]} /><ChipStack credits={12_105} showAmount={false} size={44} className="ml-6 translate-y-3" /></Cloth>,
};

export function GamePicture({ game, className }: { game: string; className?: string }) {
  return (
    <div className={cn("relative h-28 overflow-hidden sm:h-32", className)} aria-hidden>
      {PICTURES[game]}
    </div>
  );
}
