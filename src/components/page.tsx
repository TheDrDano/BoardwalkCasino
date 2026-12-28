"use client";

import Link from "next/link";
import type { ReactNode } from "react";

import { PierScene } from "@/components/play/pictures";
import { cn } from "@/lib/utils";

/** What the pages of the site are made of. A game has its own frame, see play/solo-game.tsx. */

export function Page({ children }: { children: ReactNode }) {
  return <div className="mx-auto max-w-[1500px] space-y-6 px-3 py-5 sm:px-5 sm:py-6">{children}</div>;
}

/** The title of a page, on a picture of the pier. `aside` is for the one number that matters. */
export function PageHero({
  title,
  lead,
  aside,
  children,
  large,
}: {
  title: ReactNode;
  lead?: ReactNode;
  aside?: ReactNode;
  children?: ReactNode;
  /** For the lobby. */
  large?: boolean;
}) {
  return (
    <section
      className={cn(
        "relative isolate overflow-hidden rounded-3xl border-2 border-line shadow-lg",
        large ? "p-6 pb-28 sm:p-10 sm:pb-32" : "p-5 pb-16 sm:p-8 sm:pb-20",
      )}
    >
      <div className="absolute inset-0 -z-10">
        <PierScene fireworks={large} />
        <div className="absolute inset-0 bg-linear-to-r from-veil/88 via-veil/55 via-50% to-transparent max-sm:via-veil/70 max-sm:to-veil/40" />
      </div>
      <div className="flex flex-wrap items-start justify-between gap-5">
        <div className="max-w-2xl">
          <h1
            className={cn(
              "font-black leading-[1.05] tracking-tight text-ink",
              large ? "text-4xl sm:text-6xl" : "text-3xl sm:text-5xl",
            )}
          >
            {title}
          </h1>
          {lead ? <p className="mt-3 max-w-xl text-sm font-medium leading-relaxed text-ink sm:text-base">{lead}</p> : null}
          {children ? <div className="mt-5">{children}</div> : null}
        </div>
        {aside}
      </div>
    </section>
  );
}

/** A small card on the picture. */
export function HeroCard({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="rounded-2xl border-2 border-line bg-paper/92 px-4 py-3 shadow-lg backdrop-blur">
      <p className="text-xs font-bold text-ink-soft">{label}</p>
      <div className="mt-0.5 text-xl font-black text-ink">{children}</div>
    </div>
  );
}

/** A part of a page: a heading, maybe something next to it, and what belongs to it. */
export function Block({
  title,
  note,
  aside,
  className,
  children,
}: {
  title: string;
  note?: ReactNode;
  aside?: ReactNode;
  className?: string;
  children: ReactNode;
}) {
  return (
    <section className={className}>
      <div className="mb-3 flex flex-wrap items-end justify-between gap-x-4 gap-y-1">
        <div>
          <h2 className="text-xl font-black tracking-tight text-ink">{title}</h2>
          {note ? <p className="text-sm text-ink-soft">{note}</p> : null}
        </div>
        {aside}
      </div>
      {children}
    </section>
  );
}

/** The heading inside a card. */
export function CardTitle({ children, aside }: { children: ReactNode; aside?: ReactNode }) {
  return (
    <div className="flex items-center justify-between gap-3 border-b-2 border-line px-4 py-3">
      <h2 className="font-black text-ink">{children}</h2>
      {aside}
    </div>
  );
}

/** One of a few views or filters. */
export function Pill({
  href,
  onClick,
  current,
  children,
}: {
  href?: string;
  onClick?: () => void;
  current: boolean;
  children: ReactNode;
}) {
  const className = cn(
    "whitespace-nowrap rounded-xl border-2 px-3 py-2 sm:px-4 text-sm font-bold transition-colors",
    current
      ? "border-coral bg-coral text-white"
      : "border-line bg-paper text-ink-soft hover:border-line-strong hover:text-ink",
  );
  return href ? (
    <Link href={href} aria-current={current ? "page" : undefined} className={className}>
      {children}
    </Link>
  ) : (
    <button type="button" onClick={onClick} aria-pressed={current} className={className}>
      {children}
    </button>
  );
}
