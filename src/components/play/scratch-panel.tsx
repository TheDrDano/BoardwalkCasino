"use client";

import { useCallback, useEffect, useRef } from "react";

/**
 * The foil over one scratch-card panel.
 *
 * ============================================================================
 * THE CARD IS ALREADY DECIDED AND ALREADY PAID BEFORE ANY OF THIS RUNS.
 * ============================================================================
 *
 * The bet settles server-side in one request; all nine symbols and the payout
 * are in the response. Nothing a finger does here changes an outcome, and the
 * balance has already moved. This is a cover being rubbed off something that is
 * already underneath it — which is exactly what a real scratch card is, and why
 * it is worth doing properly rather than as a fade-in.
 *
 * That is also why there is a "reveal all" escape in the board above: a player
 * who does not want to scratch, or cannot drag accurately, must never be unable
 * to see what they already won.
 *
 * The canvas holds the foil and `destination-out` compositing erases it. The
 * backing store is a fixed 120x120 regardless of the rendered size — the panels
 * are small and square, so scaling costs nothing and it keeps the pixel sampling
 * below a constant cost.
 */

const SIZE = 120;
/**
 * `willReadFrequently` is the difference between a smooth scratch and a janky
 * one. Without it the browser keeps the canvas on the GPU, and every
 * `getImageData` below forces a readback and stalls the frame — which happens
 * mid-drag, which is exactly when it is felt.
 */
const CONTEXT_OPTIONS: CanvasRenderingContext2DSettings = { willReadFrequently: true };
/** Fraction of foil that has to be gone before the panel opens itself. */
const CLEAR_THRESHOLD = 0.45;
const BRUSH = 13;

export function ScratchPanel({
  onCleared,
  cleared,
  disabled,
}: {
  onCleared: () => void;
  cleared: boolean;
  disabled?: boolean;
}) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const drawingRef = useRef(false);
  const lastRef = useRef<{ x: number; y: number } | null>(null);
  const movesRef = useRef(0);
  const doneRef = useRef(false);

  /** Paints the foil. Also the reset path when a new card is dealt. */
  const paint = useCallback(() => {
    const canvas = canvasRef.current;
    const context = canvas?.getContext("2d", CONTEXT_OPTIONS);
    if (!canvas || !context) return;

    doneRef.current = false;
    movesRef.current = 0;

    context.globalCompositeOperation = "source-over";
    context.clearRect(0, 0, SIZE, SIZE);

    const foil = context.createLinearGradient(0, 0, SIZE, SIZE);
    foil.addColorStop(0, "#b9c3cc");
    foil.addColorStop(0.45, "#e3e9ee");
    foil.addColorStop(0.55, "#aab6c1");
    foil.addColorStop(1, "#cdd6de");
    context.fillStyle = foil;
    context.fillRect(0, 0, SIZE, SIZE);

    // A little texture, so an un-scratched panel does not read as a flat
    // disabled box.
    context.strokeStyle = "rgba(255,255,255,0.35)";
    context.lineWidth = 2;
    for (let offset = -SIZE; offset < SIZE * 2; offset += 11) {
      context.beginPath();
      context.moveTo(offset, 0);
      context.lineTo(offset - SIZE, SIZE);
      context.stroke();
    }
  }, []);

  useEffect(() => {
    if (cleared) return;
    paint();
  }, [cleared, paint]);

  /** How much of the foil is gone. Sampled sparsely — this runs mid-drag. */
  const checkCleared = useCallback(() => {
    const context = canvasRef.current?.getContext("2d", CONTEXT_OPTIONS);
    if (!context || doneRef.current) return;

    const { data } = context.getImageData(0, 0, SIZE, SIZE);
    let clear = 0;
    let total = 0;

    // Every 8th pixel in each direction: 225 samples instead of 14,400, which
    // is plenty to estimate a fraction and cheap enough to run during a drag.
    for (let y = 0; y < SIZE; y += 8) {
      for (let x = 0; x < SIZE; x += 8) {
        total += 1;
        if (data[(y * SIZE + x) * 4 + 3] < 40) clear += 1;
      }
    }

    if (total > 0 && clear / total >= CLEAR_THRESHOLD) {
      doneRef.current = true;
      onCleared();
    }
  }, [onCleared]);

  const scratchAt = (event: React.PointerEvent<HTMLCanvasElement>) => {
    const canvas = canvasRef.current;
    const context = canvas?.getContext("2d", CONTEXT_OPTIONS);
    if (!canvas || !context) return;

    const rect = canvas.getBoundingClientRect();
    const x = ((event.clientX - rect.left) / rect.width) * SIZE;
    const y = ((event.clientY - rect.top) / rect.height) * SIZE;

    context.globalCompositeOperation = "destination-out";
    context.lineWidth = BRUSH * 2;
    context.lineCap = "round";
    context.lineJoin = "round";

    // Joining to the previous point matters: a fast drag delivers pointer
    // events several pixels apart, and dots alone leave a dotted trail.
    const last = lastRef.current;
    context.beginPath();
    if (last) {
      context.moveTo(last.x, last.y);
      context.lineTo(x, y);
      context.stroke();
    }
    context.arc(x, y, BRUSH, 0, Math.PI * 2);
    context.fill();

    lastRef.current = { x, y };

    movesRef.current += 1;
    // Every tenth move rather than every one: the check is the only expensive
    // thing in this handler and a tenth of a drag is far finer than the
    // threshold it is testing.
    if (movesRef.current % 10 === 0) checkCleared();
  };

  if (cleared) return null;

  return (
    <canvas
      ref={canvasRef}
      width={SIZE}
      height={SIZE}
      aria-hidden
      className="absolute inset-0 h-full w-full cursor-crosshair rounded-xl touch-none"
      onPointerDown={(event) => {
        if (disabled) return;
        drawingRef.current = true;
        lastRef.current = null;
        event.currentTarget.setPointerCapture(event.pointerId);
        scratchAt(event);
      }}
      onPointerMove={(event) => {
        if (!drawingRef.current || disabled) return;
        scratchAt(event);
      }}
      onPointerUp={() => {
        drawingRef.current = false;
        lastRef.current = null;
        checkCleared();
      }}
      onPointerLeave={() => {
        drawingRef.current = false;
        lastRef.current = null;
      }}
    />
  );
}
