import type { SVGProps } from "react";

/**
 * The icon set.
 *
 * ============================================================================
 * NO EMOJI ANYWHERE IN THIS PRODUCT. THIS FILE IS WHY.
 * ============================================================================
 *
 * Emoji look like a shortcut and cost more than they save:
 *
 *  - they render differently on every platform, so a game tile that reads as a
 *    slot machine on Windows is a vending machine on Android and a blob on an
 *    older phone;
 *  - they cannot inherit `currentColor`, so they fight every theme they are put
 *    in and cannot be dimmed, tinted or made to match a state;
 *  - they carry their own baseline and metrics, which is why an emoji in a
 *    button is never quite vertically centred;
 *  - screen readers announce them by their Unicode name, which is rarely the
 *    thing being labelled.
 *
 * Everything here is a 24x24 stroke drawing that takes its colour from
 * `currentColor` and scales cleanly. `aria-hidden` by default: these sit next
 * to text that already says what they mean, so announcing them twice is noise.
 * Pass a `title` when an icon is genuinely the only label.
 */

export type IconProps = SVGProps<SVGSVGElement> & {
  size?: number;
  title?: string;
};

function Svg({ size = 24, title, children, ...props }: IconProps & { children: React.ReactNode }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.9}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden={title ? undefined : true}
      role={title ? "img" : undefined}
      {...props}
    >
      {title ? <title>{title}</title> : null}
      {children}
    </svg>
  );
}

/* -------------------------------------------------------------------------- */
/* Games                                                                       */
/* -------------------------------------------------------------------------- */

export const Rocket = (p: IconProps) => (
  <Svg {...p}>
    <path d="M12 2.5c3.2 2 5 5.6 5 9.4l-2.4 2.4H9.4L7 11.9c0-3.8 1.8-7.4 5-9.4Z" />
    <circle cx="12" cy="9.5" r="1.9" />
    <path d="M9.4 14.3 7.2 16.5c-.6.6-.9 1.4-.9 2.2v2.1l3.3-1.4M14.6 14.3l2.2 2.2c.6.6.9 1.4.9 2.2v2.1l-3.3-1.4" />
  </Svg>
);

export const Dice = (p: IconProps) => (
  <Svg {...p}>
    <rect x="3" y="3" width="18" height="18" rx="4.5" />
    <circle cx="8.5" cy="8.5" r="1.15" fill="currentColor" stroke="none" />
    <circle cx="15.5" cy="15.5" r="1.15" fill="currentColor" stroke="none" />
    <circle cx="12" cy="12" r="1.15" fill="currentColor" stroke="none" />
  </Svg>
);

export const ThreeDice = (p: IconProps) => (
  <Svg {...p}>
    <rect x="2.5" y="8" width="9" height="9" rx="2.4" />
    <rect x="12.5" y="3.5" width="9" height="9" rx="2.4" />
    <rect x="10" y="13.5" width="8" height="8" rx="2.2" />
    <circle cx="7" cy="12.5" r=".95" fill="currentColor" stroke="none" />
    <circle cx="17" cy="8" r=".95" fill="currentColor" stroke="none" />
    <circle cx="14" cy="17.5" r=".95" fill="currentColor" stroke="none" />
  </Svg>
);

export const Gem = (p: IconProps) => (
  <Svg {...p}>
    <path d="M6 3h12l3.2 5.2L12 21 2.8 8.2 6 3Z" />
    <path d="M2.8 8.2h18.4M9 3l-1.6 5.2L12 21l4.6-12.8L15 3" />
  </Svg>
);

export const Bomb = (p: IconProps) => (
  <Svg {...p}>
    <circle cx="10.5" cy="14.5" r="6.5" />
    <path d="M15.4 10.2 17.8 7.8M17.8 7.8V5a2 2 0 0 1 2-2h1.4M17.8 7.8h2.6" />
    <path d="M7.6 12.2a3.6 3.6 0 0 1 2.5-1.6" strokeWidth="1.4" />
  </Svg>
);

export const Funnel = (p: IconProps) => (
  <Svg {...p}>
    <circle cx="12" cy="3.8" r="1.6" />
    <circle cx="7.5" cy="9.5" r="1.1" fill="currentColor" stroke="none" />
    <circle cx="16.5" cy="9.5" r="1.1" fill="currentColor" stroke="none" />
    <circle cx="12" cy="9.5" r="1.1" fill="currentColor" stroke="none" />
    <circle cx="5" cy="14.5" r="1.1" fill="currentColor" stroke="none" />
    <circle cx="19" cy="14.5" r="1.1" fill="currentColor" stroke="none" />
    <circle cx="9.5" cy="14.5" r="1.1" fill="currentColor" stroke="none" />
    <circle cx="14.5" cy="14.5" r="1.1" fill="currentColor" stroke="none" />
    <path d="M3 19.5h18" />
  </Svg>
);

export const ChartUp = (p: IconProps) => (
  <Svg {...p}>
    <path d="M3 19.5 9 12l4 3.5L21 5.5" />
    <path d="M15.5 5.5H21v5.5" />
  </Svg>
);

export const Wheel = (p: IconProps) => (
  <Svg {...p}>
    <circle cx="12" cy="12.8" r="8.2" />
    <circle cx="12" cy="12.8" r="2.4" />
    <path d="M12 4.6v3.8M12 17.2V21M3.8 12.8h3.8M16.4 12.8h3.8M6.2 7 8.9 9.7M15.1 15.9l2.7 2.7M17.8 7l-2.7 2.7M8.9 15.9 6.2 18.6" />
  </Svg>
);

export const Cards = (p: IconProps) => (
  <Svg {...p}>
    <rect x="8" y="3.5" width="12" height="17" rx="2.6" />
    <path d="M5.6 6.2 4 6.8a2.2 2.2 0 0 0-1.3 2.8l3.6 10" />
    <path d="M14 8.5c-1.6 1.4-2.6 2.4-2.6 3.6a1.7 1.7 0 0 0 2.6 1.4 1.7 1.7 0 0 0 2.6-1.4c0-1.2-1-2.2-2.6-3.6Z" />
  </Svg>
);

export const CardFan = (p: IconProps) => (
  <Svg {...p}>
    <rect x="9" y="4" width="11" height="15.5" rx="2.4" transform="rotate(9 14.5 11.75)" />
    <rect x="4" y="4.5" width="11" height="15.5" rx="2.4" transform="rotate(-9 9.5 12.25)" />
  </Svg>
);

export const Grid = (p: IconProps) => (
  <Svg {...p}>
    <rect x="3" y="3" width="18" height="18" rx="3.5" />
    <path d="M9 3v18M15 3v18M3 9h18M3 15h18" />
  </Svg>
);

export const Swords = (p: IconProps) => (
  <Svg {...p}>
    <path d="M4 3.5h3l10.5 10.5-3 3L4 6.5v-3Z" />
    <path d="M20 3.5h-3L6.5 14l3 3L20 6.5v-3Z" />
    <path d="M5.5 17.5 3 20l1.5 1.5L7 19M18.5 17.5 21 20l-1.5 1.5L17 19" />
  </Svg>
);

export const SlotMachine = (p: IconProps) => (
  <Svg {...p}>
    <rect x="2.5" y="6" width="15.5" height="14" rx="2.6" />
    <path d="M2.5 10.5h15.5M7.7 10.5V16M12.8 10.5V16M2.5 16h15.5" />
    <path d="M18 9.5h1.8a1.7 1.7 0 0 1 1.7 1.7v3.4" />
    <circle cx="21.5" cy="16" r="1.6" />
  </Svg>
);

export const Bus = (p: IconProps) => (
  <Svg {...p}>
    <rect x="3" y="4" width="18" height="12.5" rx="2.6" />
    <path d="M3 9.5h18M8.5 4v5.5M15.5 4v5.5M3 13h18" />
    <circle cx="7.5" cy="19" r="1.9" />
    <circle cx="16.5" cy="19" r="1.9" />
  </Svg>
);

export const Coin = (p: IconProps) => (
  <Svg {...p}>
    <circle cx="12" cy="12" r="8.6" />
    <circle cx="12" cy="12" r="5.4" />
    <path d="M12 9.4v5.2M10.4 10.6h3.2M10.4 13.4h3.2" strokeWidth="1.5" />
  </Svg>
);

export const Ticket = (p: IconProps) => (
  <Svg {...p}>
    <path d="M3 8.2A2.2 2.2 0 0 1 5.2 6h13.6A2.2 2.2 0 0 1 21 8.2v1.9a2 2 0 0 0 0 3.8v1.9a2.2 2.2 0 0 1-2.2 2.2H5.2A2.2 2.2 0 0 1 3 15.8v-1.9a2 2 0 0 0 0-3.8V8.2Z" />
    <path d="M14 6v2M14 11v2M14 16v2" strokeDasharray="0.1 3" strokeWidth="1.6" />
  </Svg>
);

export const Chips = (p: IconProps) => (
  <Svg {...p}>
    <ellipse cx="12" cy="7.5" rx="8.4" ry="3.6" />
    <path d="M3.6 7.5v4c0 2 3.8 3.6 8.4 3.6s8.4-1.6 8.4-3.6v-4" />
    <path d="M3.6 11.5v4c0 2 3.8 3.6 8.4 3.6s8.4-1.6 8.4-3.6v-4" />
  </Svg>
);

/* -------------------------------------------------------------------------- */
/* Slot and scratch symbols                                                    */
/* -------------------------------------------------------------------------- */

export const Crown = (p: IconProps) => (
  <Svg {...p}>
    <path d="M3 8.5 6.4 12 12 4.5 17.6 12 21 8.5l-1.7 10.2a1.4 1.4 0 0 1-1.4 1.2H6.1a1.4 1.4 0 0 1-1.4-1.2L3 8.5Z" />
  </Svg>
);

export const Star = (p: IconProps) => (
  <Svg {...p}>
    <path d="m12 3.2 2.7 5.6 6.1.9-4.4 4.3 1 6.1-5.4-2.9-5.4 2.9 1-6.1-4.4-4.3 6.1-.9L12 3.2Z" />
  </Svg>
);

export const Bell = (p: IconProps) => (
  <Svg {...p}>
    <path d="M18 9.4a6 6 0 1 0-12 0c0 5.2-2 6.7-2 6.7h16s-2-1.5-2-6.7Z" />
    <path d="M13.7 19.5a2 2 0 0 1-3.4 0" />
  </Svg>
);

export const Cherry = (p: IconProps) => (
  <Svg {...p}>
    <circle cx="7" cy="17.5" r="3.4" />
    <circle cx="16.5" cy="16" r="3.4" />
    <path d="M7 14.1C8.5 8 12 4 19 3.2M16.5 12.6c0-3 .8-5.2 2.5-6.6" />
  </Svg>
);

export const Lemon = (p: IconProps) => (
  <Svg {...p}>
    <path d="M4.6 14.2c-2-3.6.4-8.4 4.6-9.5 4.2-1.1 9 1.4 10.2 4.8 1.2 3.4-1.7 7.9-6 8.9-4.3 1-7.4-1.2-8.8-4.2Z" />
    <path d="M9.4 8.4 15 15.4" strokeWidth="1.4" />
  </Svg>
);

export const Grape = (p: IconProps) => (
  <Svg {...p}>
    <circle cx="12" cy="9" r="2.3" />
    <circle cx="8" cy="13" r="2.3" />
    <circle cx="16" cy="13" r="2.3" />
    <circle cx="12" cy="17" r="2.3" />
    <path d="M12 6.7V4.2c0-.9.8-1.6 1.7-1.6H16" />
  </Svg>
);

export const Clover = (p: IconProps) => (
  <Svg {...p}>
    <path d="M12 12c-1.6-1.8-4.4-2.4-5.8-1-1.4 1.4-.8 4.2 1 5.8M12 12c1.6-1.8 4.4-2.4 5.8-1 1.4 1.4.8 4.2-1 5.8M12 12c-1.8-1.6-2.4-4.4-1-5.8 1.4-1.4 4.2-.8 5.8 1M12 12c1.8 1.6 2.4 4.4 1 5.8-1.4 1.4-4.2.8-5.8-1" />
  </Svg>
);

export const Seven = (p: IconProps) => (
  <Svg {...p}>
    <path d="M7 5h10l-6 15" strokeWidth="2.6" />
  </Svg>
);

export const Question = (p: IconProps) => (
  <Svg {...p}>
    <circle cx="12" cy="12" r="9" />
    <path d="M9.4 9.4a2.7 2.7 0 0 1 5.2.9c0 1.8-2.6 2.4-2.6 4" />
    <circle cx="12" cy="17.2" r=".95" fill="currentColor" stroke="none" />
  </Svg>
);

export const Burst = (p: IconProps) => (
  <Svg {...p}>
    <path d="m12 2.5 2 4.4 4.6-1.6-1.6 4.6 4.5 2-4.5 2 1.6 4.6-4.6-1.6-2 4.4-2-4.4-4.6 1.6 1.6-4.6-4.5-2 4.5-2L5.4 5.3 10 6.9l2-4.4Z" />
  </Svg>
);

/* -------------------------------------------------------------------------- */
/* Card suits                                                                  */
/* -------------------------------------------------------------------------- */

export const Spade = (p: IconProps) => (
  <Svg {...p} strokeWidth={1.6}>
    <path d="M12 3.2c0 3.4-6.8 5.6-6.8 10.2A3.6 3.6 0 0 0 12 15.6a3.6 3.6 0 0 0 6.8-2.2C18.8 8.8 12 6.6 12 3.2Z" />
    <path d="M12 15.6c0 2.6-.7 4.2-1.8 5.2h3.6c-1.1-1-1.8-2.6-1.8-5.2Z" />
  </Svg>
);

export const Club = (p: IconProps) => (
  <Svg {...p} strokeWidth={1.6}>
    <circle cx="12" cy="7.2" r="3.5" />
    <circle cx="7.4" cy="13" r="3.5" />
    <circle cx="16.6" cy="13" r="3.5" />
    <path d="M12 13.4c0 3.8-.8 6.2-2 7.4h4c-1.2-1.2-2-3.6-2-7.4Z" />
  </Svg>
);

export const Heart = (p: IconProps) => (
  <Svg {...p} strokeWidth={1.6}>
    <path d="M12 20.6S3.6 15.4 3.6 9.6A4.6 4.6 0 0 1 12 7a4.6 4.6 0 0 1 8.4 2.6c0 5.8-8.4 11-8.4 11Z" />
  </Svg>
);

export const Diamond = (p: IconProps) => (
  <Svg {...p} strokeWidth={1.6}>
    <path d="M12 2.6 20 12l-8 9.4L4 12l8-9.4Z" />
  </Svg>
);

/**
 * The four suits, in the order src/shared/cards.mjs uses: spades, hearts,
 * diamonds, clubs. Filled, because a card pip is a solid shape.
 */
export const SUIT_ICONS = [Spade, Heart, Diamond, Club] as const;

/* -------------------------------------------------------------------------- */
/* Interface                                                                   */
/* -------------------------------------------------------------------------- */

export const Chat = (p: IconProps) => (
  <Svg {...p}>
    <path d="M20.5 12.4c0 4-3.8 7.2-8.5 7.2-1 0-2-.15-2.9-.42L4 21l1.5-3.7A6.9 6.9 0 0 1 3.5 12.4c0-4 3.8-7.2 8.5-7.2s8.5 3.2 8.5 7.2Z" />
  </Svg>
);

export const Trophy = (p: IconProps) => (
  <Svg {...p}>
    <path d="M7 4.5h10v5a5 5 0 0 1-10 0v-5Z" />
    <path d="M7 6H4.6v1.6A3.4 3.4 0 0 0 8 11M17 6h2.4v1.6A3.4 3.4 0 0 1 16 11" />
    <path d="M12 14.5v3M8.5 20.5h7l-.7-3h-5.6l-.7 3Z" />
  </Svg>
);

export const Shield = (p: IconProps) => (
  <Svg {...p}>
    <path d="M12 2.8 4.5 6v6c0 4.5 3.1 8 7.5 9.2 4.4-1.2 7.5-4.7 7.5-9.2V6L12 2.8Z" />
    <path d="m8.8 11.8 2.2 2.3 4.2-4.4" />
  </Svg>
);

/** A padlock, for password rooms. */
export const Lock = (p: IconProps) => (
  <Svg {...p}>
    <rect x="4.5" y="10.5" width="15" height="10" rx="2.2" />
    <path d="M8.2 10.5V7.8a3.8 3.8 0 0 1 7.6 0v2.7" />
  </Svg>
);

/** Two figures, for open rooms and member counts. */
export const Users = (p: IconProps) => (
  <Svg {...p}>
    <circle cx="9.5" cy="8.5" r="3.4" />
    <path d="M3.4 20.2a6.1 6.1 0 0 1 12.2 0" />
    <path d="M16.2 5.6a3.4 3.4 0 0 1 0 6.6M17.6 14.6a6.1 6.1 0 0 1 3 5.6" />
  </Svg>
);

/** A globe, for the proxy browser. */
export const Globe = (p: IconProps) => (
  <Svg {...p}>
    <circle cx="12" cy="12" r="9" />
    <path d="M3 12h18M12 3c2.6 2.7 2.6 15.3 0 18M12 3c-2.6 2.7-2.6 15.3 0 18" />
  </Svg>
);

export const Close = (p: IconProps) => (
  <Svg {...p}>
    <path d="M6 6l12 12M18 6 6 18" />
  </Svg>
);

export const ArrowLeft = (p: IconProps) => (
  <Svg {...p}>
    <path d="M19 12H5M11 6l-6 6 6 6" />
  </Svg>
);

export const ArrowRight = (p: IconProps) => (
  <Svg {...p}>
    <path d="M5 12h14M13 6l6 6-6 6" />
  </Svg>
);

export const CaretUp = (p: IconProps) => (
  <Svg {...p}>
    <path d="m6 15 6-6 6 6" />
  </Svg>
);

export const CaretDown = (p: IconProps) => (
  <Svg {...p}>
    <path d="m6 9 6 6 6-6" />
  </Svg>
);

export const Swap = (p: IconProps) => (
  <Svg {...p}>
    <path d="M4 8h13M13.5 4.5 17 8l-3.5 3.5M20 16H7M10.5 12.5 7 16l3.5 3.5" />
  </Svg>
);

export const Moon = (p: IconProps) => (
  <Svg {...p}>
    <path d="M20 14.2A8.2 8.2 0 1 1 9.8 4a6.6 6.6 0 0 0 10.2 10.2Z" />
  </Svg>
);
export const Sun = (p: IconProps) => (
  <Svg {...p}>
    <circle cx="12" cy="12" r="4.4" />
    <path d="M12 2.5v2.6M12 18.9v2.6M2.5 12h2.6M18.9 12h2.6M5.3 5.3l1.9 1.9M16.8 16.8l1.9 1.9M18.7 5.3l-1.9 1.9M7.2 16.8l-1.9 1.9" />
  </Svg>
);

/**
 * The wordmark: a boardwalk sun over water. Filled rather than stroked so it
 * holds up at favicon size.
 */
export const Logo = ({ size = 28, ...props }: IconProps) => (
  <svg width={size} height={size} viewBox="0 0 32 32" fill="none" aria-hidden {...props}>
    <circle cx="16" cy="13" r="7" fill="currentColor" opacity="0.95" />
    <path
      d="M3 22.5h26M5 26h22M8 29.5h16"
      stroke="currentColor"
      strokeWidth="2.6"
      strokeLinecap="round"
      opacity="0.75"
    />
  </svg>
);

/**
 * The inline token mark that sits before every chip amount.
 *
 * Filled and solid rather than stroked, because it renders at 10-12px next to a
 * number and a 1.9px stroke at that size turns into mush. It was a "◎"
 * character first, which is not an emoji but had the same problems: no colour
 * control, and a different width on every platform, so chip amounts did not
 * line up in a column.
 */
export const ChipMark = ({ size = 12, ...props }: IconProps) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="none" aria-hidden {...props}>
    <circle cx="12" cy="12" r="10" fill="currentColor" opacity="0.28" />
    <circle cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="2.6" strokeDasharray="4 3.2" />
    <circle cx="12" cy="12" r="4.4" fill="currentColor" />
  </svg>
);

/* -------------------------------------------------------------------------- */
/* Registry                                                                    */
/* -------------------------------------------------------------------------- */

/**
 * Name -> component, so data files can reference an icon without importing JSX.
 *
 * `src/lib/games.ts` is imported by server code, the seed script and client
 * components alike; putting a React component in it would drag JSX into all
 * three. A string key keeps that file plain data.
 */
export const ICONS = {
  rocket: Rocket,
  dice: Dice,
  threeDice: ThreeDice,
  gem: Gem,
  bomb: Bomb,
  funnel: Funnel,
  chartUp: ChartUp,
  wheel: Wheel,
  cards: Cards,
  cardFan: CardFan,
  grid: Grid,
  swords: Swords,
  slotMachine: SlotMachine,
  bus: Bus,
  coin: Coin,
  ticket: Ticket,
  chips: Chips,
  crown: Crown,
  star: Star,
  bell: Bell,
  cherry: Cherry,
  lemon: Lemon,
  grape: Grape,
  clover: Clover,
  seven: Seven,
  question: Question,
  burst: Burst,
  spade: Spade,
  club: Club,
  heart: Heart,
  diamond: Diamond,
  chat: Chat,
  trophy: Trophy,
  shield: Shield,
  lock: Lock,
  users: Users,
  globe: Globe,
  close: Close,
  arrowLeft: ArrowLeft,
  arrowRight: ArrowRight,
  caretUp: CaretUp,
  caretDown: CaretDown,
  swap: Swap,
  sun: Sun,
  moon: Moon,
  logo: Logo,
  chipMark: ChipMark,
} as const;

export type IconName = keyof typeof ICONS;

/** Renders an icon by name. Falls back to a question mark rather than crashing. */
export function Icon({ name, ...props }: IconProps & { name: IconName | string }) {
  const Component = ICONS[name as IconName] ?? Question;
  return <Component {...props} />;
}

/** Google's "G", in the four colours their sign-in button guidelines ask for. */
export function GoogleMark({ size = 18 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 18 18" aria-hidden>
      <path
        fill="#4285F4"
        d="M17.64 9.2c0-.64-.06-1.25-.16-1.84H9v3.48h4.84a4.14 4.14 0 0 1-1.8 2.72v2.26h2.92c1.7-1.57 2.68-3.88 2.68-6.62Z"
      />
      <path
        fill="#34A853"
        d="M9 18c2.43 0 4.47-.8 5.96-2.18l-2.92-2.26c-.8.54-1.84.86-3.04.86-2.34 0-4.32-1.58-5.03-3.7H.96v2.33A9 9 0 0 0 9 18Z"
      />
      <path
        fill="#FBBC05"
        d="M3.97 10.72a5.4 5.4 0 0 1 0-3.44V4.95H.96a9 9 0 0 0 0 8.1l3.01-2.33Z"
      />
      <path
        fill="#EA4335"
        d="M9 3.58c1.32 0 2.5.45 3.44 1.35l2.58-2.59A9 9 0 0 0 .96 4.95l3.01 2.33C4.68 5.16 6.66 3.58 9 3.58Z"
      />
    </svg>
  );
}
