import { memo } from "react";

/**
 * Playing cards, drawn as SVG so they stay sharp from a 32px poker seat to a full screen.
 *
 * The corner index is large on purpose, and there's only one: it's what you read, also when
 * cards overlap. The two larger sizes have their pips and figures next to it. On the two small
 * ones those would be a smudge, so they get one large suit instead.
 */

const RANKS = ["2", "3", "4", "5", "6", "7", "8", "9", "10", "J", "Q", "K", "A"];
const SUIT_NAMES = ["spades", "hearts", "diamonds", "clubs"];

export type CardSize = "xs" | "sm" | "md" | "lg";

export const CARD_SIZES: Record<CardSize, string> = {
  xs: "h-9 w-6",
  sm: "h-12 w-8",
  md: "h-[84px] w-[60px]",
  lg: "h-28 w-20",
};

/** @returns "10 of hearts". For screen readers, which can't see the drawing. */
export const cardName = (card: number) =>
  `${RANKS[card % 13]} of ${SUIT_NAMES[Math.floor(card / 13)]}`;

/** In a box from -10 to 10, in the order of shared/cards.mjs: spades, hearts, diamonds, clubs. */
const SUIT_PATHS = [
  "M0 -10C1 -5 9 -1.5 9 4A4.6 4.6 0 0 1 1.3 6.6C1.5 8.3 2.4 9.4 3.6 10H-3.6C-2.4 9.4 -1.5 8.3 -1.3 6.6A4.6 4.6 0 0 1 -9 4C-9 -1.5 -1 -5 0 -10Z",
  "M0 9.6C-3 6 -9.6 2 -9.6 -3.6A5 5 0 0 1 0 -5.6A5 5 0 0 1 9.6 -3.6C9.6 2 3 6 0 9.6Z",
  "M0 -10.4C2 -6.4 5 -2.8 8 0C5 2.8 2 6.4 0 10.4C-2 6.4 -5 2.8 -8 0C-5 -2.8 -2 -6.4 0 -10.4Z",
  "M-1.3 3.4A4.7 4.7 0 1 1 -4.4 -2.4A4.7 4.7 0 1 1 4.4 -2.4A4.7 4.7 0 1 1 1.3 3.4C1.5 6.6 2.4 8.8 4 10H-4C-2.4 8.8 -1.5 6.6 -1.3 3.4Z",
];

function Suit({ suit, x, y, size, turned }: { suit: number; x: number; y: number; size: number; turned?: boolean }) {
  return (
    <path
      d={SUIT_PATHS[suit]}
      transform={`translate(${x} ${y})${turned ? " rotate(180)" : ""} scale(${size / 20})`}
    />
  );
}

/** Where the pips go on a printed card: columns left, middle and right; rows from 0 to 1. */
const [L, M, R] = [47, 64.5, 82];
const PIPS: Record<number, Array<[number, number]>> = {
  2: [[M, 0], [M, 1]],
  3: [[M, 0], [M, 0.5], [M, 1]],
  4: [[L, 0], [R, 0], [L, 1], [R, 1]],
  5: [[L, 0], [R, 0], [M, 0.5], [L, 1], [R, 1]],
  6: [[L, 0], [R, 0], [L, 0.5], [R, 0.5], [L, 1], [R, 1]],
  7: [[L, 0], [R, 0], [M, 0.25], [L, 0.5], [R, 0.5], [L, 1], [R, 1]],
  8: [[L, 0], [R, 0], [M, 0.25], [L, 0.5], [R, 0.5], [M, 0.75], [L, 1], [R, 1]],
  9: [[L, 0], [R, 0], [L, 1 / 3], [R, 1 / 3], [M, 0.5], [L, 2 / 3], [R, 2 / 3], [L, 1], [R, 1]],
  10: [[L, 0], [R, 0], [M, 1 / 6], [L, 1 / 3], [R, 1 / 3], [L, 2 / 3], [R, 2 / 3], [M, 5 / 6], [L, 1], [R, 1]],
};

const SKIN = "oklch(0.88 0.05 60)";
const GOLD = "oklch(0.82 0.14 82)";
const GOLD_DEEP = "oklch(0.62 0.13 66)";
const NAVY = "oklch(0.33 0.07 268)";
const RED = "oklch(0.55 0.2 27)";
const SEA = "oklch(0.62 0.12 224)";

/** The top half of a figure, in a box of 58 by 56. The other half is the same, upside down. */
function Half({ rank, red }: { rank: "J" | "Q" | "K"; red: boolean }) {
  const robe = red ? RED : NAVY;
  const trim = red ? NAVY : RED;
  const hair = rank === "K" ? "oklch(0.72 0.03 70)" : rank === "Q" ? "oklch(0.5 0.1 50)" : "oklch(0.72 0.12 78)";
  return (
    <g strokeLinejoin="round" strokeLinecap="round">
      {/* What they carry: a sword, a flower and a halberd. */}
      {rank === "K" ? (
        <g stroke={NAVY} strokeWidth="0.7">
          <path d="M49 56V13L50.5 9L52 13V56Z" fill="oklch(0.9 0.01 240)" />
          <path d="M45.5 41H55.5V44H45.5Z" fill={GOLD} />
        </g>
      ) : rank === "J" ? (
        <g stroke={NAVY} strokeWidth="0.7">
          <path d="M7 56V8H8.8V56Z" fill={GOLD_DEEP} />
          <path d="M8 1L10.4 9H5.6ZM8.8 11C14 10 15.5 14 15 19C13 16.5 11 16.5 8.8 17Z" fill="oklch(0.9 0.01 240)" />
        </g>
      ) : (
        <g>
          <path d="M49 56C48 46 48 40 49.5 33" stroke="oklch(0.55 0.12 150)" strokeWidth="1.4" fill="none" />
          {[0, 72, 144, 216, 288].map((turn) => (
            <ellipse key={turn} cx="49.5" cy="25" rx="2.7" ry="4" fill={trim} transform={`rotate(${turn} 49.5 29.4)`} />
          ))}
          <circle cx="49.5" cy="29.4" r="2" fill={GOLD} />
        </g>
      )}

      {/* Hair behind the face */}
      {rank === "Q" ? (
        <path d="M18 17C14 28 15 37 19 42H39C43 37 44 28 40 17Z" fill={hair} stroke={NAVY} strokeWidth="0.7" />
      ) : (
        <path d="M18.5 15C16 24 17 31 20 34H38C41 31 42 24 39.5 15Z" fill={hair} stroke={NAVY} strokeWidth="0.7" />
      )}

      {/* The robe, its stripes and the collar */}
      <path d="M1 56C3 44 12 38 22 35H36C46 38 55 44 57 56Z" fill={robe} stroke={NAVY} strokeWidth="0.8" />
      <path d="M8 56C9 49 13 44 18 42M50 56C49 49 45 44 40 42" stroke={GOLD} strokeWidth="2.6" fill="none" />
      <path d="M22 35L29 56L36 35Z" fill={GOLD} stroke={NAVY} strokeWidth="0.6" />
      <path d="M26.6 43H31.4M27.6 48H30.4" stroke={robe} strokeWidth="1.6" />
      <path d="M18 37C22 33 36 33 40 37C38 42 33 43.5 29 40.5C25 43.5 20 42 18 37Z" fill="white" stroke={NAVY} strokeWidth="0.7" />
      {[22.5, 26, 32, 35.5].map((x) => (
        <circle key={x} cx={x} cy="38" r="0.7" fill={NAVY} />
      ))}

      {/* The face */}
      <path d="M25.6 29H32.4V35C31 37 27 37 25.6 35Z" fill="oklch(0.8 0.06 55)" />
      <path d="M20.8 15H37.2V22C37.2 28.5 33 32.6 29 32.6C25 32.6 20.8 28.5 20.8 22Z" fill={SKIN} stroke={NAVY} strokeWidth="0.7" />
      <g fill={NAVY}>
        <ellipse cx="25.3" cy="20.6" rx="1" ry="1.25" />
        <ellipse cx="32.7" cy="20.6" rx="1" ry="1.25" />
      </g>
      <path d="M23.4 18C24.4 17.1 26 17.1 27 17.8M31 17.8C32 17.1 33.6 17.1 34.6 18M29 21V24.4H30.2" stroke={NAVY} strokeWidth="0.65" fill="none" />
      {rank === "K" ? (
        <path d="M20.8 21.5C22 26 25.5 25.6 29 24.8C32.5 25.6 36 26 37.2 21.5C38 31 34 37.5 29 38.5C24 37.5 20 31 20.8 21.5ZM26.6 28C28 28.9 30 28.9 31.4 28C30.4 26.9 27.6 26.9 26.6 28Z" fill={hair} fillRule="evenodd" stroke={NAVY} strokeWidth="0.7" />
      ) : (
        <>
          <path d="M26.8 27.6C28 28.8 30 28.8 31.2 27.6C30 27 28 27 26.8 27.6Z" fill={RED} />
          {rank === "Q" ? <g fill={RED} opacity="0.3"><circle cx="23.4" cy="25" r="1.6" /><circle cx="34.6" cy="25" r="1.6" /></g> : null}
        </>
      )}

      {/* Crown, tiara and cap */}
      {rank === "J" ? (
        <g stroke={NAVY} strokeWidth="0.7">
          <path d="M37 9C43 4 49 0 54 2C53 7 46 11 38 11.5Z" fill={SEA} />
          <path d="M17.5 15.5C15 7 24 2 32 3.5C39 4.8 42.5 10 41 15.5C34 13.5 25 13.5 17.5 15.5Z" fill={robe} />
          <path d="M17.5 15.5C25 13.5 34 13.5 41 15.5V18C34 16 25 16 17.5 18Z" fill={GOLD} />
        </g>
      ) : (
        <g stroke={NAVY} strokeWidth="0.7">
          <path
            d={rank === "K" ? "M18 16L15.5 2.5L22.5 8.5L29 0.5L35.5 8.5L42.5 2.5L40 16Z" : "M19 16L18.5 6L23.5 10L29 3L34.5 10L39.5 6L39 16Z"}
            fill={GOLD}
          />
          <path d="M18.4 13H39.6V17.2C33 15.4 25 15.4 18.4 17.2Z" fill={trim} />
          {(rank === "K" ? [[15.5, 2.5], [29, 0.8], [42.5, 2.5]] : [[18.5, 6], [29, 3], [39.5, 6]]).map(([x, y]) => (
            <circle key={x} cx={x} cy={y} r="1.5" fill={SEA} />
          ))}
          <circle cx="29" cy="14.6" r="1.4" fill="white" />
        </g>
      )}
    </g>
  );
}

function Figure({ rank, suit }: { rank: "J" | "Q" | "K"; suit: number }) {
  const red = suit === 1 || suit === 2;
  return (
    <g transform="translate(33 13)">
      <rect width="58" height="114" rx="3" fill="oklch(0.965 0.03 88)" />
      <Half rank={rank} red={red} />
      <g transform="rotate(180 29 57)">
        <Half rank={rank} red={red} />
      </g>
      <path d="M0 55H58V59H0Z" fill={GOLD} stroke={NAVY} strokeWidth="0.7" />
      <path d="M4 57H54" stroke={red ? RED : NAVY} strokeWidth="1.8" strokeDasharray="1.8 3" />
      <rect width="58" height="114" rx="3" fill="none" stroke={GOLD_DEEP} strokeWidth="1.2" />
      <Suit suit={suit} x={rank === "J" ? 50 : 7.5} y={rank === "J" ? 17 : 8} size={11} />
      <Suit suit={suit} x={rank === "J" ? 8 : 50.5} y={rank === "J" ? 97 : 106} size={11} turned />
    </g>
  );
}

/**
 * A single face.
 *
 * @param card 0..51. The suit is `floor(card / 13)` and the rank is `card % 13`.
 */
export const CardFace = memo(function CardFace({ card, size = "md" }: { card: number; size?: CardSize }) {
  const suit = Math.floor(card / 13);
  const label = RANKS[card % 13];
  const red = suit === 1 || suit === 2;
  const small = size === "xs" || size === "sm";
  const pips = PIPS[Number(label)];

  return (
    <svg
      viewBox="0 0 100 140"
      role="img"
      aria-label={cardName(card)}
      className="block h-full w-full"
      fill={red ? "var(--color-table-red)" : "var(--color-navy)"}
    >
      <text
        x={small ? 32 : 16}
        y={small ? 52 : 31}
        fontSize={small ? 58 : 33}
        fontWeight="900"
        textAnchor="middle"
        letterSpacing={label === "10" ? -4 : 0}
        // The 10 is the only one with two characters.
        textLength={label === "10" ? (small ? 56 : 26) : undefined}
        lengthAdjust="spacingAndGlyphs"
      >
        {label}
      </text>
      {small ? (
        <Suit suit={suit} x={62} y={101} size={58} />
      ) : (
        <>
          <Suit suit={suit} x={16} y={47} size={21} />
          {pips ? (
            pips.map(([x, row], index) => (
              <Suit key={index} suit={suit} x={x} y={25 + row * 90} size={label === "10" || label === "9" ? 19 : 22} turned={row > 0.5} />
            ))
          ) : label === "A" ? (
            <>
              <circle cx="58" cy="76" r="33" fill="none" stroke={GOLD} strokeWidth="1.4" />
              <circle cx="58" cy="76" r="36.5" fill="none" stroke={GOLD} strokeWidth="0.7" strokeDasharray="1.5 2.5" />
              <Suit suit={suit} x={58} y={76} size={46} />
            </>
          ) : (
            <Figure rank={label as "J" | "Q" | "K"} suit={suit} />
          )}
        </>
      )}
    </svg>
  );
});

/** A sun over the boards of the pier, the same whichever way up it lies. */
export const CardBack = memo(function CardBack() {
  return (
    <svg viewBox="0 0 100 140" className="block h-full w-full" aria-hidden>
      <rect width="100" height="140" fill="oklch(0.985 0.01 84)" />
      <svg x="6" y="6" width="88" height="128" viewBox="-44 -64 88 128">
        <rect x="-44" y="-64" width="88" height="128" fill="oklch(0.42 0.13 20)" />
        {Array.from({ length: 24 }, (_, ray) => (
          <path key={ray} d="M0 0L-10 -90H10Z" fill="oklch(0.55 0.18 26)" transform={`rotate(${ray * 15 + 7.5}) scale(0.6 1)`} />
        ))}
        {[-1, 1].map((half) => (
          <g key={half} transform={half === 1 ? "rotate(180)" : undefined}>
            {[0, 1, 2].map((wave) => (
              <path
                key={wave}
                d={`M-46 ${-45 - wave * 7}q5.75 -5 11.5 0t11.5 0t11.5 0t11.5 0t11.5 0t11.5 0t11.5 0t11.5 0V-70H-46Z`}
                fill={["oklch(0.5 0.12 226)", "oklch(0.41 0.11 232)", "oklch(0.33 0.08 250)"][wave]}
                stroke={GOLD}
                strokeWidth="0.6"
              />
            ))}
          </g>
        ))}
        <circle r="21" fill="oklch(0.33 0.08 250)" stroke={GOLD} strokeWidth="1.6" />
        <circle r="15" fill={GOLD} />
        <path d="M-15.5 -4.4H15.5M-15.5 0H15.5M-15.5 4.4H15.5" stroke="oklch(0.33 0.08 250)" strokeWidth="1.7" />
        <circle r="18" fill="none" stroke={GOLD} strokeWidth="0.6" strokeDasharray="1.4 2" />
        <rect x="-42" y="-62" width="84" height="124" fill="none" stroke={GOLD} strokeWidth="1" rx="2" />
      </svg>
    </svg>
  );
});
