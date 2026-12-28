"use client";

import { useEffect, useRef, type ReactNode } from "react";

import { motion } from "@/lib/motion";
import { useTheme } from "@/lib/theme";
import { cn } from "@/lib/utils";

/**
 * Runs `frame` with the milliseconds since `id` changed, until `ms` have passed. That can be
 * never: the roulette wheel goes on turning.
 *
 * The clock is the real one, so a tab that was in the background is right again as soon as you
 * look at it. With motion off there's only the last frame, at `resultAt`: the moment everybody
 * else sees the result.
 */
export function usePlayback(
  id: string | undefined,
  ms: number,
  frame: (elapsed: number) => void,
  resultAt = ms,
) {
  const latest = useRef(frame);
  latest.current = frame;
  const newest = useRef(id);
  newest.current = id;

  useEffect(() => {
    if (id === undefined) return;
    const last = Number.isFinite(ms) ? ms : resultAt;
    if (motion() === "off") {
      const timer = setTimeout(() => latest.current(last), resultAt);
      return () => clearTimeout(timer);
    }
    const started = performance.now();
    let request = requestAnimationFrame(function next() {
      // The page can already be drawing the next bet, with this effect not stopped yet.
      if (newest.current !== id) return;
      const elapsed = performance.now() - started;
      if (motion() === "off") {
        latest.current(Math.max(last, Math.min(elapsed, ms)));
        return;
      }
      latest.current(Math.min(elapsed, ms));
      if (elapsed < ms) request = requestAnimationFrame(next);
    });
    return () => cancelAnimationFrame(request);
    // `ms` belongs to `id`.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id]);
}

export type Paint = (ctx: CanvasRenderingContext2D, width: number, height: number) => void;

/** A canvas as large as its box, and sharp on every screen. Call `repaint` to draw. */
export function useStage(paint: Paint) {
  useTheme(); // Its colours come from the page, so it's drawn again when those change.
  const canvas = useRef<HTMLCanvasElement>(null);
  const latest = useRef(paint);
  latest.current = paint;

  const repaint = () => {
    const element = canvas.current;
    const ctx = element?.getContext("2d");
    if (!element || !ctx || element.width === 0) return;
    const scale = element.width / element.clientWidth;
    ctx.setTransform(scale, 0, 0, scale, 0, 0);
    ctx.clearRect(0, 0, element.clientWidth, element.clientHeight);
    latest.current(ctx, element.clientWidth, element.clientHeight);
  };

  useEffect(() => {
    const element = canvas.current!;
    const observer = new ResizeObserver(() => {
      const density = Math.min(devicePixelRatio, 2);
      element.width = Math.round(element.clientWidth * density);
      element.height = Math.round(element.clientHeight * density);
      repaint();
    });
    observer.observe(element);
    // Numbers on the dice and the slots use the site's font, which can arrive later.
    void document.fonts.ready.then(repaint);
    return () => observer.disconnect();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // A new bet option or result changes the picture too.
  useEffect(repaint);

  return { canvas, repaint };
}

/** The site's colours, for drawing. */
export const color = (name: string) =>
  getComputedStyle(document.documentElement).getPropertyValue(`--color-${name}`).trim();

export function Stage({
  canvas,
  className,
  children,
}: {
  canvas: React.RefObject<HTMLCanvasElement | null>;
  className?: string;
  children?: ReactNode;
}) {
  return (
    <div className={cn("relative min-h-0 flex-1 overflow-hidden", className)}>
      <canvas ref={canvas} className="absolute inset-0 h-full w-full" aria-hidden />
      {children}
    </div>
  );
}
