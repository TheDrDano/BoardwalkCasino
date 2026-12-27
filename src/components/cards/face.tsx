import { SUIT_ICONS } from "@/components/icons";
import { cn } from "@/lib/utils";

/**
 * Playing cards, drawn as SVG so they stay sharp from a 32px poker seat to a 112px hand.
 *
 * Every face is a large corner index and one large suit. Printed pips don't work at these
 * sizes: they run into the index, and a ten turns into a smudge. The index is what you read,
 * also when cards overlap.
 */

const RANKS = ["2", "3", "4", "5", "6", "7", "8", "9", "10", "J", "Q", "K", "A"];
const SUIT_NAMES = ["spades", "hearts", "diamonds", "clubs"];

export type CardSize = "xs" | "sm" | "md" | "lg";

export const CARD_SIZES: Record<CardSize, string> = {
  xs: "h-9 w-6",
  sm: "h-12 w-8",
  md: "h-20 w-14",
  lg: "h-28 w-20",
};

/** Font and icon sizes in px. */
const METRICS: Record<CardSize, { index: number; small: number; large: number }> = {
  xs: { index: 12, small: 0, large: 13 },
  sm: { index: 15, small: 0, large: 18 },
  md: { index: 21, small: 12, large: 30 },
  lg: { index: 28, small: 16, large: 44 },
};

/** @returns "10 of hearts". For screen readers, which can't see the drawing. */
export const cardName = (card: number) =>
  `${RANKS[card % 13]} of ${SUIT_NAMES[Math.floor(card / 13)]}`;

/**
 * A single face.
 *
 * @param card 0..51. The suit is `floor(card / 13)` and the rank is `card % 13`.
 */
export function CardFace({ card, size = "md" }: { card: number; size?: CardSize }) {
  const suit = Math.floor(card / 13);
  const Suit = SUIT_ICONS[suit];
  const red = suit === 1 || suit === 2;
  const metric = METRICS[size];

  return (
    <div
      role="img"
      aria-label={cardName(card)}
      className={cn("relative h-full w-full", red ? "text-table-red" : "text-ink")}
    >
      <span className="absolute left-[8%] top-[5%] flex flex-col items-center leading-none">
        <span style={{ fontSize: metric.index }} className="font-black tracking-tighter">
          {RANKS[card % 13]}
        </span>
        {metric.small > 0 ? <Suit size={metric.small} fill="currentColor" className="mt-0.5" /> : null}
      </span>
      <Suit size={metric.large} fill="currentColor" className="absolute bottom-[6%] right-[7%]" />
    </div>
  );
}

/**
 * The back of a card.
 *
 * Deliberately busy: a face-down card should be unmistakable across a table at
 * a glance, and a plain block of colour reads as an empty slot instead.
 */
export function CardBack({ size = "md" }: { size?: CardSize }) {
  return (
    <div className="relative h-full w-full overflow-hidden rounded-[inherit] bg-coral-deep">
      <div
        className="absolute inset-0 opacity-40"
        style={{
          backgroundImage:
            "repeating-linear-gradient(45deg, transparent 0 4px, rgba(255,255,255,0.5) 4px 5px), repeating-linear-gradient(-45deg, transparent 0 4px, rgba(255,255,255,0.35) 4px 5px)",
        }}
      />
      <div className="absolute inset-[8%] rounded-[3px] border border-white/45" />
      <div className="absolute inset-0 flex items-center justify-center">
        <span className="text-white/80">
          <BackMark size={size} />
        </span>
      </div>
    </div>
  );
}

function BackMark({ size }: { size: CardSize }) {
  const px = size === "xs" ? 10 : size === "sm" ? 13 : size === "md" ? 20 : 28;
  return (
    <svg width={px} height={px} viewBox="0 0 24 24" fill="none" aria-hidden>
      <circle cx="12" cy="12" r="9" stroke="currentColor" strokeWidth="2" opacity="0.9" />
      <circle cx="12" cy="12" r="3.4" fill="currentColor" />
    </svg>
  );
}
