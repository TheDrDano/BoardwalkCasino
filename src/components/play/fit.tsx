"use client";

import { useEffect, useRef, useState, type CSSProperties, type ReactNode } from "react";

/** How large a board is at its normal size. `wide` ones put their parts side by side. */
export type Size = { width: number; height: number; wide?: boolean };

/** Everything around a board: the header, the title and the edges of the panel. */
const AROUND = 190;

/**
 * Makes a board as large as the page has room for, and never smaller than normal.
 *
 * Everything in it grows together, so cards, buttons and text keep their proportions. With more
 * than one size, it takes the one that ends up largest; inside, `group-data-wide/fit:` styles
 * apply when that's a wide one.
 */
export function Fit({ sizes, max = 1.9, children }: { sizes: Size[]; max?: number; children: ReactNode }) {
  const box = useRef<HTMLDivElement>(null);
  const [fit, setFit] = useState<{ zoom: number; wide: boolean }>({ zoom: 1, wide: false });

  useEffect(() => {
    const measure = () => {
      const width = box.current!.clientWidth;
      const height = innerHeight - AROUND;
      const options = sizes
        .map((size) => ({
          zoom: Math.min(width / size.width, height / size.height, max),
          wide: Boolean(size.wide),
        }))
        .sort((a, b) => b.zoom - a.zoom);
      // On a phone nothing fits larger, and then the normal, narrow layout is the right one.
      const next = options[0].zoom > 1 ? options[0] : { zoom: 1, wide: false };
      setFit((current) =>
        current.wide === next.wide && Math.abs(current.zoom - next.zoom) < 0.01 ? current : next,
      );
    };
    const observer = new ResizeObserver(measure);
    observer.observe(box.current!);
    addEventListener("resize", measure);
    return () => {
      observer.disconnect();
      removeEventListener("resize", measure);
    };
  }, [sizes, max]);

  return (
    <div ref={box} className="flex min-h-0 flex-1 flex-col">
      <div
        className="group/fit flex flex-1 flex-col justify-center"
        data-wide={fit.wide || undefined}
        style={{ zoom: fit.zoom } as CSSProperties}
      >
        {children}
      </div>
    </div>
  );
}
