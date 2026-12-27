"use client";

import { useEffect, useRef } from "react";

import { drawBurst, drawNight, drawRocket, drawSparks, PIER } from "@/components/play/night";
import { useStage } from "@/components/play/stage";
import { motion } from "@/lib/motion";

/** Up to here the rocket crosses the picture. After that it stays put and the sky moves. */
const CROSSED = Math.log(3);

type Mark = { name: string; at: number; mine: boolean };

/**
 * The firework of Crash.
 *
 * It is always drawn at the server's last multiplier, moved there smoothly between two ticks.
 * The number on screen is the server's own.
 */
export function CrashSky({
  phase,
  multiplier,
  marks,
}: {
  phase: "betting" | "running" | "bust" | "idle";
  multiplier: number;
  /** Who got out, and where. */
  marks: Mark[];
}) {
  const scene = useRef({ height: 0, burstAt: 0, phase, trail: [] as Array<{ at: number; height: number }> });

  const { canvas, repaint } = useStage((ctx, w, h) => {
    const state = scene.current;
    const now = performance.now();
    const size = Math.min(w / 720, h / 400) * 1.15;
    const up = Math.max(0, state.height - CROSSED) * 0.75;
    drawNight(ctx, w, h, now, up);

    const flying = state.phase === "running" || state.phase === "bust";
    const start = { x: w * 0.3, y: h * PIER - 30 * size };
    const end = { x: w * 0.72, y: h * 0.3 };
    const spot = (height: number) => {
      const part = Math.min(height, CROSSED) / CROSSED;
      const past = Math.min(state.height, CROSSED) / CROSSED;
      const over = state.height - Math.max(height, CROSSED);
      const x = start.x + (end.x - start.x) * part;
      const y = start.y + (end.y - start.y) * part ** 1.55;
      // What lies behind sinks away with the pier once the rocket stays in its place.
      return past < 1 ? { x, y } : { x: x - Math.max(0, over) * w * 0.32, y: y + Math.max(0, over) * h * 0.75 };
    };

    if (!flying) {
      drawRocket(ctx, start.x, start.y, -Math.PI / 2, size, now, false);
      return;
    }

    const tip = spot(state.height);
    const from = up > 0 ? Math.max(0, state.height - 1.6) : 0;
    ctx.beginPath();
    for (let n = 0; n <= 50; n += 1) {
      const point = spot(from + ((state.height - from) * n) / 50);
      if (n === 0) ctx.moveTo(point.x, point.y);
      else ctx.lineTo(point.x, point.y);
    }
    ctx.lineWidth = 4 * size;
    ctx.lineCap = "round";
    ctx.strokeStyle = "rgba(255,196,110,.55)";
    ctx.stroke();

    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    const family = getComputedStyle(ctx.canvas).fontFamily;
    for (const mark of marks) {
      const point = spot(Math.log(mark.at));
      if (point.y > h) continue;
      ctx.fillStyle = mark.mine ? "oklch(0.82 0.19 145)" : "white";
      ctx.beginPath();
      ctx.arc(point.x, point.y, 5 * size, 0, Math.PI * 2);
      ctx.fill();
      ctx.font = `800 ${11.5 * size}px ${family}`;
      const text = `${mark.name} ${mark.at.toFixed(2)}×`;
      const wide = ctx.measureText(text).width + 14 * size;
      const fill = ctx.fillStyle;
      ctx.fillStyle = "rgba(15,12,40,.78)";
      ctx.beginPath();
      ctx.roundRect(point.x - wide / 2, point.y + 9 * size, wide, 19 * size, 7 * size);
      ctx.fill();
      ctx.fillStyle = fill;
      ctx.fillText(text, point.x, point.y + 19 * size);
    }

    const before = spot(Math.max(0, state.height - 0.04));
    const angle = state.height < 0.04 ? -Math.PI / 2 : Math.atan2(tip.y - before.y, tip.x - before.x);
    drawSparks(
      ctx,
      now,
      (back) => {
        const past = state.trail.findLast((entry) => entry.at <= now - back);
        return past ? spot(past.height) : null;
      },
      size,
    );
    if (state.phase === "running") drawRocket(ctx, tip.x, tip.y, up > 0 ? -Math.PI / 3 : angle, size, now);
    else drawBurst(ctx, tip.x, tip.y, now - state.burstAt, h * 0.4, state.burstAt % 1000);
  });

  // The loop only starts once, so it reads the newest numbers from here.
  const latest = useRef({ phase, multiplier });
  latest.current = { phase, multiplier };

  useEffect(() => {
    const still = motion() === "off";
    let request = 0;
    let before = performance.now();
    const next = (now: number) => {
      const state = scene.current;
      const to = Math.log(Math.max(1, latest.current.multiplier));
      if (state.phase !== latest.current.phase) {
        if (latest.current.phase === "bust") {
          // Someone who comes in after the bang doesn't get it again.
          state.burstAt = state.phase === "running" ? now : now - 10_000;
          state.height = to;
        } else {
          state.trail = [];
          state.height = latest.current.phase === "running" ? to : 0;
        }
        state.phase = latest.current.phase;
      }
      if (state.phase === "running") {
        state.height += (to - state.height) * (still ? 1 : Math.min(1, (now - before) / 70));
        state.trail.push({ at: now, height: state.height });
        if (state.trail.length > 90) state.trail.shift();
      }
      // The calm scene moves slowly, so it doesn't need every frame.
      if (state.phase === "running" || now - state.burstAt < 2_500 || now - before > (still ? 500 : 60)) {
        repaint();
        before = now;
      }
      request = requestAnimationFrame(next);
    };
    request = requestAnimationFrame(next);
    return () => cancelAnimationFrame(request);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  return <canvas ref={canvas} className="absolute inset-0 h-full w-full" aria-hidden />;
}
