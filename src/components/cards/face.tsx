import { SUIT_ICONS } from "@/components/icons";
import { cn } from "@/lib/utils";

/**
 * BIG Studio's playing cards, drawn rather than borrowed.
 *
 * ============================================================================
 * ONE SVG PER CARD, AT ANY SIZE, WITH NO IMAGE FILES.
 * ============================================================================
 *
 * The obvious alternatives are both worse here. A sprite sheet of 52 faces is
 * an asset to ship, cache and redraw the day the palette changes, and it is
 * fixed-resolution on a page that renders the same card at 32px in a poker seat
 * and at 112px in video poker. Unicode playing-card characters (🂡…) are the
 * other tempting shortcut and are simply not usable: no colour control, a
 * different glyph on every platform, and half of them absent entirely.
 *
 * So each face is composed from the suit icons already in the icon set:
 *
 *  - CORNER INDICES top-left and bottom-right, the bottom one rotated. This is
 *    what makes a card readable when it is overlapped in a fan, which is how
 *    cards are shown at a poker table and in a blackjack hand — the middle of
 *    the card is hidden and the corner is all you have.
 *  - PIP LAYOUTS for 2 through 10, in the traditional arrangement, with the
 *    lower half of each layout mirrored the way a real deck does it.
 *  - A large centred device for the court cards and the ace, because drawing a
 *    recognisable jack at 14mm is a fool's errand and every real deck cheats
 *    the same way at small sizes.
 *
 * The layout is expressed in a coordinate space of 0..1 across the face, so one
 * description drives every size. See PIPS below.
 */

const RANKS = ["2", "3", "4", "5", "6", "7", "8", "9", "10", "J", "Q", "K", "A"];

/**
 * Pip positions for each numbered rank.
 *
 * `[x, y, mirror]` — x and y are 0..1 across the pip area, and `mirror` says
 * whether the pip is repeated at `1 - y`.
 *
 * ============================================================================
 * MIRRORING IS DECLARED, NOT INFERRED FROM y < 0.5.
 * ============================================================================
 *
 * Inferring it is the obvious shortcut and it is wrong: the seven and the ten
 * both carry pips in the upper half that a real deck does NOT repeat, so the
 * rule silently produced an eight-pip seven and an eleven-pip ten. A card whose
 * pip count disagrees with its own corner index is the sort of thing nobody
 * reports and everybody notices.
 *
 * Counts, for anyone editing this: 2→2, 3→3, 4→4, 5→5, 6→6, 7→7, 8→8, 9→9,
 * 10→10. Any change here should be checked against that list.
 */
type Pip = [x: number, y: number, mirror: boolean];

const PIPS: Record<string, Pip[]> = {
  "2": [
    [0.5, 0, true],
  ],
  "3": [
    [0.5, 0, true],
    [0.5, 0.5, false],
  ],
  "4": [
    [0, 0, true],
    [1, 0, true],
  ],
  "5": [
    [0, 0, true],
    [1, 0, true],
    [0.5, 0.5, false],
  ],
  "6": [
    [0, 0, true],
    [1, 0, true],
    [0, 0.5, false],
    [1, 0.5, false],
  ],
  "7": [
    [0, 0, true],
    [1, 0, true],
    [0, 0.5, false],
    [1, 0.5, false],
    [0.5, 0.25, false],
  ],
  "8": [
    [0, 0, true],
    [1, 0, true],
    [0, 0.5, false],
    [1, 0.5, false],
    [0.5, 0.25, false],
    [0.5, 0.75, false],
  ],
  "9": [
    [0, 0, true],
    [1, 0, true],
    [0, 0.33, true],
    [1, 0.33, true],
    [0.5, 0.5, false],
  ],
  "10": [
    [0, 0, true],
    [1, 0, true],
    [0, 0.33, true],
    [1, 0.33, true],
    [0.5, 0.17, false],
    [0.5, 0.83, false],
  ],
};

/** Ranks that get a centred device instead of pips. */
const COURT = new Set(["J", "Q", "K", "A"]);

export type CardSize = "xs" | "sm" | "md" | "lg";

export const CARD_SIZES: Record<CardSize, string> = {
  xs: "h-9 w-6",
  sm: "h-12 w-8",
  md: "h-20 w-14",
  lg: "h-28 w-20",
};

/** Index/pip scale per size, in px. Tuned by eye, not by formula. */
const METRICS: Record<CardSize, { index: number; suit: number; pip: number; court: number }> = {
  xs: { index: 8, suit: 6, pip: 0, court: 13 },
  sm: { index: 10, suit: 7, pip: 7, court: 18 },
  md: { index: 15, suit: 10, pip: 11, court: 30 },
  lg: { index: 20, suit: 13, pip: 15, court: 42 },
};

/**
 * A single face.
 *
 * @param card 0..51 — suit is `floor(card / 13)`, rank is `card % 13`.
 */
export function CardFace({ card, size = "md" }: { card: number; size?: CardSize }) {
  const rank = RANKS[card % 13];
  const suitIndex = Math.floor(card / 13);
  const Suit = SUIT_ICONS[suitIndex];

  // Hearts and diamonds. The check is on the index rather than the name so it
  // survives a reordering of the icon list without silently turning every
  // diamond black.
  const red = suitIndex === 1 || suitIndex === 2;
  const metric = METRICS[size];
  const tone = red ? "text-table-red" : "text-ink";

  const corner = (
    <span className="flex flex-col items-center leading-none">
      <span style={{ fontSize: metric.index }} className="font-black tabular-nums">
        {rank}
      </span>
      <Suit size={metric.suit} fill="currentColor" className="mt-[1px]" />
    </span>
  );

  return (
    <div className={cn("relative h-full w-full", tone)}>
      {/* Corner indices. Absolutely positioned so the middle of the card is
          free for the pips, and so an overlapped card still reads. */}
      <span className="absolute left-[6%] top-[3%]">{corner}</span>
      <span className="absolute bottom-[3%] right-[6%] rotate-180">{corner}</span>

      {COURT.has(rank) ? (
        <span className="absolute inset-0 flex items-center justify-center">
          <Suit
            size={metric.court}
            fill="currentColor"
            className={cn(rank === "A" ? "opacity-90" : "opacity-25")}
          />
          {rank !== "A" ? (
            <span
              className="absolute font-black leading-none"
              style={{ fontSize: metric.court * 0.72 }}
            >
              {rank}
            </span>
          ) : null}
        </span>
      ) : metric.pip > 0 ? (
        <span className="absolute inset-x-[26%] inset-y-[12%]">
          {(PIPS[rank] ?? []).flatMap(([x, y, mirror], pipIndex) => {
            const positions = mirror ? [y, 1 - y] : [y];

            return positions.map((top, copy) => (
              <Suit
                key={`${pipIndex}-${copy}`}
                size={metric.pip}
                fill="currentColor"
                className="absolute"
                style={{
                  left: `${x * 100}%`,
                  top: `${top * 100}%`,
                  // Pips below the middle are printed upside down, which is what
                  // makes a card read the same either way up.
                  transform: `translate(-50%, -50%) ${top > 0.5 ? "rotate(180deg)" : ""}`,
                }}
              />
            ));
          })}
        </span>
      ) : (
        // At `xs` the pips would be three pixels across and turn to mush, so
        // the card falls back to a single centred suit under the indices.
        <span className="absolute inset-0 flex items-center justify-center">
          <Suit size={metric.court} fill="currentColor" className="opacity-25" />
        </span>
      )}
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
