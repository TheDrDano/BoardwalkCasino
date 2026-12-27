"use client";

import { useCallback, useEffect, useRef, useState } from "react";

import { cn } from "@/lib/utils";

/**
 * The pull lever.
 *
 * ============================================================================
 * A DELIBERATE GESTURE, NOT A CLICK TARGET.
 * ============================================================================
 *
 * Slots, and anything else that wants a physical feel, are fired by dragging
 * this down rather than tapping a button. That does three things:
 *
 *  1. It makes the bet feel like an act. A slot machine you tap is a spreadsheet
 *     with pictures; the pull is most of what the game is.
 *  2. It is the friction that stops accidental repeat bets. A click fires on
 *     mousedown-mouseup in the same spot, so a double-click is two bets. A drag
 *     past a threshold cannot be done twice by accident.
 *  3. It gives the round a natural cooldown: the lever springs back over ~600ms
 *     and will not arm again until it has, so the reels are never interrupted
 *     mid-spin by the next pull.
 *
 * NONE OF THAT IS THE RATE LIMIT. The real one is the token bucket in
 * src/server/play.ts — this is client code and a script never touches it.
 *
 * Keyboard and screen-reader users get a plain button: `role="button"` with
 * Enter/Space, because "drag a handle 60 pixels" is not an accessible control
 * and a game nobody can play from a keyboard is a worse game.
 */

const PULL_DISTANCE = 64;
const RETURN_MS = 600;

export function Lever({
  onPull,
  disabled,
  label = "Pull to spin",
}: {
  onPull: () => void;
  disabled?: boolean;
  label?: string;
}) {
  const [offset, setOffset] = useState(0);
  const [springing, setSpringing] = useState(false);

  const trackRef = useRef<HTMLDivElement>(null);
  const draggingRef = useRef(false);
  const firedRef = useRef(false);

  const release = useCallback(() => {
    draggingRef.current = false;
    setSpringing(true);
    setOffset(0);
    // Stay disarmed until the handle has visibly returned, so one gesture is
    // one spin no matter how fast the player is.
    setTimeout(() => {
      setSpringing(false);
      firedRef.current = false;
    }, RETURN_MS);
  }, []);

  const move = useCallback(
    (clientY: number) => {
      if (!draggingRef.current || !trackRef.current) return;

      const top = trackRef.current.getBoundingClientRect().top;
      const next = Math.max(0, Math.min(PULL_DISTANCE, clientY - top - 18));
      setOffset(next);

      if (next >= PULL_DISTANCE - 2 && !firedRef.current) {
        firedRef.current = true;
        onPull();
        release();
      }
    },
    [onPull, release],
  );

  // Listeners go on the WINDOW, not the handle: a fast drag outruns the element
  // and the pointer ends up over the page, where a handle-scoped listener never
  // sees it and the lever sticks half way down.
  useEffect(() => {
    const onMove = (event: PointerEvent) => move(event.clientY);
    const onUp = () => {
      if (draggingRef.current) release();
    };

    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onUp);
    window.addEventListener("pointercancel", onUp);

    return () => {
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onUp);
      window.removeEventListener("pointercancel", onUp);
    };
  }, [move, release]);

  const armed = !disabled && !springing;

  const fire = () => {
    if (!armed || firedRef.current) return;
    firedRef.current = true;
    setOffset(PULL_DISTANCE);
    onPull();
    release();
  };

  return (
    <div className="flex flex-col items-center gap-2 select-none">
      <div
        ref={trackRef}
        className={cn(
          "relative h-[104px] w-3 rounded-full border-2 border-line bg-mist",
          !armed && "opacity-40",
        )}
      >
        <div
          role="button"
          tabIndex={disabled ? -1 : 0}
          aria-label={label}
          aria-disabled={!armed}
          onPointerDown={(event) => {
            if (!armed) return;
            (event.target as HTMLElement).setPointerCapture?.(event.pointerId);
            draggingRef.current = true;
          }}
          onKeyDown={(event) => {
            if (event.key === "Enter" || event.key === " ") {
              event.preventDefault();
              fire();
            }
          }}
          className={cn(
            "absolute left-1/2 h-9 w-9 -translate-x-1/2 rounded-full border-4 border-coral-deep bg-coral",
            "shadow-lg shadow-coral/30",
            armed ? "cursor-grab active:cursor-grabbing" : "cursor-not-allowed",
            springing && "transition-[top] duration-500 ease-out",
          )}
          style={{ top: offset }}
        />
      </div>

      <span className="text-[10px] font-black uppercase tracking-wider text-ink-faint">
        {armed ? label : "…"}
      </span>
    </div>
  );
}
