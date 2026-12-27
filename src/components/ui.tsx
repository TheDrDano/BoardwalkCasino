"use client";

import type { ComponentProps, CSSProperties, ReactNode } from "react";

import { CARD_SIZES, CardBack, CardFace, type CardSize } from "@/components/cards/face";
import { ChipMark, Logo } from "@/components/icons";
import { CREDITS_PER_CHIP, formatChips } from "@shared/chips.mjs";
import { avatarStyle, cn } from "@/lib/utils";

/**
 * The small shared pieces. Everything here is presentational — no fetching, no
 * game logic, no chip arithmetic beyond formatting.
 */

/* -------------------------------------------------------------------------- */
/* Buttons                                                                     */
/* -------------------------------------------------------------------------- */

/**
 * Button variants.
 *
 * TEXT COLOUR IS CHOSEN PER BACKGROUND, NOT SHARED.
 *
 * Coral, grass and berry are mid-lightness and carry white text; sunshine is a
 * bright yellow and needs dark ink on it. Using one text colour for all of them
 * — the tempting simplification — puts white on yellow, which is the one
 * combination in this palette that fails contrast outright.
 *
 * The chunky bottom border is what makes these read as arcade buttons rather
 * than flat rectangles: it is a cheap 3D edge that lifts on hover and settles
 * on press.
 */
const VARIANTS = {
  primary:
    "bg-coral text-white border-b-4 border-coral-deep hover:bg-coral-deep hover:border-coral-deep active:border-b-2 active:translate-y-[2px]",
  bet: "bg-grass text-white border-b-4 border-grass-deep hover:brightness-105 active:border-b-2 active:translate-y-[2px]",
  cash: "bg-sunshine text-ink border-b-4 border-sunshine-deep hover:brightness-105 active:border-b-2 active:translate-y-[2px]",
  ghost:
    "bg-paper text-ink border-2 border-line hover:border-line-strong hover:bg-mist active:translate-y-[1px]",
  danger:
    "bg-berry-wash text-berry-deep border-2 border-berry/40 hover:bg-berry/15 active:translate-y-[1px]",
} as const;

export function Button({
  variant = "primary",
  className,
  children,
  ...props
}: ComponentProps<"button"> & { variant?: keyof typeof VARIANTS }) {
  return (
    <button
      className={cn(
        "inline-flex items-center justify-center gap-2 rounded-xl px-4 py-2.5 text-sm font-bold",
        "transition-all active:scale-[0.98]",
        // A disabled bet button must LOOK disabled. Half the buttons in this app
        // become unavailable mid-round, and a player who cannot tell will keep
        // clicking and conclude the game is broken.
        "disabled:pointer-events-none disabled:opacity-40 disabled:saturate-50",
        VARIANTS[variant],
        className,
      )}
      {...props}
    >
      {children}
    </button>
  );
}

/* -------------------------------------------------------------------------- */
/* Chips                                                                       */
/* -------------------------------------------------------------------------- */

export function Chips({
  credits,
  className,
  compact,
  showSign,
}: {
  credits: number;
  className?: string;
  compact?: boolean;
  showSign?: boolean;
}) {
  const sign = showSign && credits > 0 ? "+" : "";

  return (
    <span className={cn("tnum inline-flex items-center gap-1 font-bold", className)}>
      <ChipMark className="shrink-0 text-sunshine-deep" size={12} />
      {sign}
      {formatChips(credits, { compact })}
    </span>
  );
}

export function Multiplier({ value, className }: { value: number; className?: string }) {
  return (
    <span
      className={cn(
        "tnum font-black",
        value >= 10 ? "text-sunshine-deep" : value >= 2 ? "text-grass" : value > 0 ? "text-ink" : "text-ink-faint",
        className,
      )}
    >
      {value.toFixed(2)}×
    </span>
  );
}

/* -------------------------------------------------------------------------- */
/* Chrome                                                                      */
/* -------------------------------------------------------------------------- */

export function Panel({
  className,
  children,
  ...props
}: ComponentProps<"div">) {
  return (
    <div className={cn("panel p-4", className)} {...props}>
      {children}
    </div>
  );
}

/**
 * A player's avatar: their uploaded picture, or initials on a generated colour.
 *
 * The generated one is not a placeholder to be replaced — most players will
 * never upload anything, so it has to look deliberate on its own. The hue is
 * stored per account so it never changes under someone.
 */
export function Avatar({
  name,
  hue,
  size = 28,
  className,
  avatarKey,
}: {
  name: string;
  hue: number;
  size?: number;
  className?: string;
  /** Filename of an uploaded picture, or null/undefined for the generated one. */
  avatarKey?: string | null;
}) {
  if (avatarKey) {
    return (
      // Plain <img>, not next/image. These are tiny, already content-hashed and
      // immutable, and served from our own route — the optimiser would add a
      // round trip and a cache layer to save nothing.
      // eslint-disable-next-line @next/next/no-img-element
      <img
        src={`/api/avatars/${avatarKey}`}
        alt=""
        width={size}
        height={size}
        className={cn("shrink-0 rounded-full object-cover", className)}
        style={{ width: size, height: size }}
        title={name}
        loading="lazy"
        decoding="async"
      />
    );
  }

  // THE DEFAULT IS THE BOARDWALK MARK, NOT INITIALS.
  //
  // Initials look like a placeholder waiting to be replaced, and most players
  // will never upload anything — so the fallback has to be a deliberate piece
  // of design rather than a stand-in. The per-account hue stays, so two people
  // with no picture are still told apart at a glance in chat and at a table.
  return (
    <span
      className={cn(
        "inline-flex shrink-0 items-center justify-center rounded-full text-white",
        className,
      )}
      style={{ ...avatarStyle(hue), width: size, height: size }}
      title={name}
    >
      <Logo size={Math.round(size * 0.62)} />
    </span>
  );
}

export function Badge({
  children,
  tone = "neutral",
  className,
}: {
  children: ReactNode;
  tone?: "neutral" | "grass" | "berry" | "sunshine" | "sea" | "coral";
  className?: string;
}) {
  const tones = {
    neutral: "bg-mist text-ink-soft border-line-strong",
    grass: "bg-grass/12 text-grass border-grass/35",
    berry: "bg-berry/12 text-berry border-berry/35",
    sunshine: "bg-sunshine/12 text-sunshine-deep border-sunshine/35",
    sea: "bg-sea/12 text-sea border-sea/35",
    coral: "bg-coral-wash text-coral-deep border-coral/35",
  };

  return (
    <span
      className={cn(
        "inline-flex items-center gap-1 rounded-md border px-2 py-0.5 text-[11px] font-bold uppercase tracking-wide",
        tones[tone],
        className,
      )}
    >
      {children}
    </span>
  );
}

/* -------------------------------------------------------------------------- */
/* Stake input                                                                 */
/* -------------------------------------------------------------------------- */

/**
 * The bet amount box.
 *
 * ============================================================================
 * IT HOLDS A STRING, NOT A NUMBER, AND CONVERTS ONLY ON SUBMIT.
 * ============================================================================
 *
 * A controlled numeric input reformats what the player is typing while they
 * type it: "1." becomes "1", so the decimal point can never be entered, and
 * clearing the box snaps it back to 0. Holding the raw text and parsing at the
 * boundary is what makes it behave like a text field, which is what it is.
 */
export function StakeInput({
  value,
  onChange,
  balance,
  min,
  max,
  disabled,
  label = "Bet amount",
}: {
  value: string;
  onChange: (value: string) => void;
  balance: number;
  min: number;
  max: number;
  disabled?: boolean;
  label?: string;
}) {
  const current = Number(value.replace(/,/g, "")) * CREDITS_PER_CHIP;

  const setCredits = (credits: number) => {
    const clamped = Math.max(min, Math.min(credits, Math.min(max, balance)));
    onChange(String(clamped / CREDITS_PER_CHIP));
  };

  return (
    <div className="space-y-2">
      <div className="flex items-center justify-between text-[11px] font-bold uppercase tracking-wide text-ink-faint">
        <span>{label}</span>
        <button
          type="button"
          className="tabular-nums transition-colors hover:text-sunshine"
          onClick={() => setCredits(balance)}
          disabled={disabled}
        >
          Balance <Chips credits={balance} className="text-ink-soft" />
        </button>
      </div>

      <div className="flex items-stretch gap-1.5">
        <div className="relative flex-1">
          <ChipMark
            className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-sunshine-deep"
            size={14}
          />
          <input
            inputMode="decimal"
            value={value}
            onChange={(event) => onChange(event.target.value)}
            disabled={disabled}
            className={cn(
              "tnum w-full rounded-xl border border-line bg-sand/70 py-2.5 pl-8 pr-3",
              "font-bold text-ink outline-none transition-colors",
              "focus:border-sea/60 disabled:opacity-50",
            )}
          />
        </div>

        <button
          type="button"
          onClick={() => setCredits(Math.max(min, Math.floor(current / 2)))}
          disabled={disabled}
          className="rounded-xl border border-line bg-mist px-3 text-xs font-bold text-ink-soft transition-colors hover:border-line-strong hover:text-ink disabled:opacity-40"
        >
          ½
        </button>
        <button
          type="button"
          onClick={() => setCredits(current * 2)}
          disabled={disabled}
          className="rounded-xl border border-line bg-mist px-3 text-xs font-bold text-ink-soft transition-colors hover:border-line-strong hover:text-ink disabled:opacity-40"
        >
          2×
        </button>
      </div>

      <div className="flex gap-1.5">
        {[100, 500, 1_000, 5_000].map((chips) => (
          <button
            key={chips}
            type="button"
            onClick={() => setCredits(chips * CREDITS_PER_CHIP)}
            disabled={disabled}
            className="tnum flex-1 rounded-lg border border-line/70 bg-sand/50 py-1.5 text-[11px] font-bold text-ink-faint transition-colors hover:border-sunshine/40 hover:text-sunshine disabled:opacity-40"
          >
            {chips >= 1_000 ? `${chips / 1_000}k` : chips}
          </button>
        ))}
      </div>
    </div>
  );
}

/* -------------------------------------------------------------------------- */
/* Cards                                                                       */
/* -------------------------------------------------------------------------- */

/**
 * ============================================================================
 * WHY CARDS ARE KEYED BY WHAT THEY ARE, NOT BY WHERE THEY SIT.
 * ============================================================================
 *
 * Every hand on the site used `key={index}`, which tells React that the card in
 * slot 2 is the same card it was last render — whatever is actually in it. That
 * is true while a hand only grows, and false in the three moments that matter:
 *
 *   - the hole card turning over, where a face-down placeholder and a real card
 *     swap places and React reuses one node for the other;
 *   - a split, where cards move between hands and every index shifts;
 *   - a new shoe, where the whole array is replaced at once.
 *
 * In each case React patches a new face into an old node instead of mounting a
 * new one. The deal animation does not run for a card that genuinely arrived,
 * and does run for cards that merely moved — which is the twitch.
 *
 * Keying by slot AND value makes the identity honest: unchanged cards keep
 * their node and stay still, a changed slot mounts fresh and deals in once.
 */
export function cardKey(index: number, card: number | null, prefix = ""): string {
  return `${prefix}${index}:${card === null ? "slot" : card}`;
}

/**
 * The stagger for a deal, in milliseconds.
 *
 * `index * 70` reads beautifully on the opening deal and is wrong for every
 * card after it: the sixth card of a hand waited 350ms before appearing, which
 * looks like the table has hung rather than like a card being dealt. Only the
 * opening cards are dealt as a batch, so only they are staggered.
 */
export function dealDelay(index: number, opening = 2): string | undefined {
  return index < opening ? `${index * 70}ms` : undefined;
}

/**
 * A playing card: the drawing is in cards/face.tsx, and this is the frame around it, the empty
 * place and the way it moves.
 *
 * A dealt card flies in from the shoe with its back up and turns over on the way. `turned` does
 * only that last part, for a card that was already lying there.
 */
export function PlayingCard({
  card,
  hidden,
  size = "md",
  className,
  dealt,
  turned,
  style,
}: {
  /** 0..51, or null for an empty place. */
  card: number | null;
  hidden?: boolean;
  size?: CardSize;
  className?: string;
  dealt?: boolean;
  turned?: boolean;
  /** For staggering a deal — see the animationDelay at the call sites. */
  style?: CSSProperties;
}) {
  if (card === null) {
    return (
      <div
        className={cn(
          "rounded-lg border-2 border-dashed border-line/60 bg-sand/30",
          "group-data-felt/felt:border-white/25 group-data-felt/felt:bg-black/12",
          CARD_SIZES[size],
          className,
        )}
      />
    );
  }

  const side = "absolute inset-0 overflow-hidden rounded-[inherit] border border-black/25 bg-paper backface-hidden";
  const turning = !hidden && (dealt || turned);
  return (
    <div
      className={cn("relative rounded-lg perspective-[700px]", CARD_SIZES[size], dealt && "animate-deal", className)}
      style={style}
    >
      <div
        className={cn("absolute inset-0 rounded-[inherit] shadow-card transform-3d", turning && "animate-turn")}
        style={style?.animationDelay ? { animationDelay: style.animationDelay } : undefined}
      >
        <div className={side}>{hidden ? <CardBack /> : <CardFace card={card} size={size} />}</div>
        {turning ? (
          <div className={cn(side, "rotate-y-180")} aria-hidden>
            <CardBack />
          </div>
        ) : null}
      </div>
    </div>
  );
}

/** A table: a padded rail with cloth in it. Everything on it is a light colour. */
export function Felt({ className, children }: { className?: string; children: ReactNode }) {
  return (
    <div className="felt-rail flex min-h-0 flex-1 rounded-[1.75rem] p-2">
      <div className="felt-surface relative flex min-w-0 flex-1 overflow-hidden rounded-[1.3rem]">
        <div className="felt-nap pointer-events-none absolute inset-0" />
        <div data-felt className={cn("group/felt relative flex min-w-0 flex-1 flex-col text-white", className)}>
          {children}
        </div>
      </div>
    </div>
  );
}

/* -------------------------------------------------------------------------- */
/* Misc                                                                        */
/* -------------------------------------------------------------------------- */

export function EmptyState({ title, hint }: { title: string; hint?: string }) {
  return (
    <div className="flex flex-col items-center justify-center gap-1 py-10 text-center">
      <p className="text-sm font-bold text-ink-soft">{title}</p>
      {hint ? <p className="text-xs text-ink-faint">{hint}</p> : null}
    </div>
  );
}

export function Stat({ label, value }: { label: string; value: ReactNode }) {
  return (
    <div className="rounded-xl border border-line bg-sand/40 px-3 py-2.5">
      <p className="text-[10px] font-bold uppercase tracking-wider text-ink-faint">{label}</p>
      <p className="tnum mt-0.5 text-lg font-black text-ink">{value}</p>
    </div>
  );
}

/** While a page waits for the home server, or when it couldn't load. */
export function Loading({ error }: { error?: string | null }) {
  return (
    <p role="status" className="px-4 py-24 text-center text-sm font-bold text-ink-faint">
      {error ?? "Loading…"}
    </p>
  );
}
