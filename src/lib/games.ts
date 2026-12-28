/**
 * The game catalogue.
 *
 * Client-safe — no engine code, no secrets. This is the ONE list; the lobby,
 * the nav, the admin panel's game table and the seed all read it, so adding a
 * game is an entry here plus an engine, not four hand-maintained lists that
 * drift. (The estate has been through the four-lists version; see the comment
 * above `products` in Sites/www/lib/site.ts.)
 */

import type { IconName } from "@/components/icons";

export type GameKind = "solo" | "live";

export type GameCategory = "originals" | "table" | "slots" | "instant" | "live";

export type GameMeta = {
  key: string;
  name: string;
  tagline: string;
  kind: GameKind;
  category: GameCategory;
  /** Two-stop gradient for the lobby tile, as Tailwind-free raw CSS colors. */
  gradient: [string, string];
  /** Key into ICONS in src/components/icons.tsx. Never an emoji — see that file. */
  icon: IconName;
  /** Rendered on the tile so a player can see the edge before playing. */
  edgeLabel: string;
  /** Highest multiplier the game can pay, for the tile's "up to" line. */
  maxWin: string;
  /** Multi-request games keep a row in `active_rounds`. */
  stateful: boolean;
  sortOrder: number;
};

export const GAMES: GameMeta[] = [
  /* ----------------------------------------------------------- originals -- */
  {
    key: "crash",
    name: "Crash",
    tagline: "Everyone rides the same curve. Cash out before it busts.",
    kind: "live",
    category: "live",
    gradient: ["#ff2d6f", "#ff9d00"],
    icon: "rocket",
    edgeLabel: "1% edge",
    maxWin: "1000x",
    stateful: false,
    sortOrder: 1,
  },
  {
    key: "dice",
    name: "Dice",
    tagline: "Pick your odds, roll under or over. The purest bet here.",
    kind: "solo",
    category: "originals",
    gradient: ["#00d4ff", "#0066ff"],
    icon: "dice",
    edgeLabel: "1% edge",
    maxWin: "9900x",
    stateful: false,
    sortOrder: 2,
  },
  {
    key: "mines",
    name: "Mines",
    tagline: "Reveal gems, dodge the bombs, bank it whenever you like.",
    kind: "solo",
    category: "originals",
    gradient: ["#7c3aed", "#db2777"],
    icon: "gem",
    edgeLabel: "1% edge",
    maxWin: "5000000x",
    stateful: true,
    sortOrder: 3,
  },
  {
    key: "plinko",
    name: "Plinko",
    tagline: "Drop the ball, watch it bounce, pray for the outer bucket.",
    kind: "solo",
    category: "originals",
    gradient: ["#f59e0b", "#ef4444"],
    icon: "funnel",
    edgeLabel: "1% edge",
    maxWin: "1000x",
    stateful: false,
    sortOrder: 4,
  },
  {
    key: "limbo",
    name: "Limbo",
    tagline: "Name a multiplier. The roll either clears it or it doesn't.",
    kind: "solo",
    category: "originals",
    gradient: ["#06b6d4", "#8b5cf6"],
    icon: "chartUp",
    edgeLabel: "1% edge",
    maxWin: "1000000x",
    stateful: false,
    sortOrder: 5,
  },
  {
    key: "hilo",
    name: "Hi-Lo",
    tagline: "Higher or lower, card after card, multiplier compounding.",
    kind: "solo",
    category: "originals",
    gradient: ["#ec4899", "#8b5cf6"],
    icon: "cards",
    edgeLabel: "1% edge",
    maxWin: "unbounded",
    stateful: true,
    sortOrder: 7,
  },
  {
    key: "ride-the-bus",
    name: "Ride the Bus",
    tagline: "Colour, high-low, inside-out, then the suit. Four questions, one ladder.",
    kind: "solo",
    category: "originals",
    gradient: ["#f97316", "#0ea5e9"],
    icon: "bus",
    edgeLabel: "1% a stage",
    maxWin: "300x",
    stateful: true,
    sortOrder: 9,
  },

  /* --------------------------------------------------------------- table -- */
  {
    key: "blackjack",
    name: "Blackjack",
    tagline: "Split, double, insure. Dealer stands on all 17s.",
    kind: "solo",
    category: "table",
    gradient: ["#16a34a", "#065f46"],
    icon: "spade",
    edgeLabel: "0.5% edge",
    maxWin: "3x",
    stateful: true,
    sortOrder: 20,
  },
  {
    key: "roulette",
    name: "Roulette",
    tagline: "European single zero. The full felt, every bet on it.",
    kind: "solo",
    category: "table",
    gradient: ["#dc2626", "#1f2937"],
    icon: "wheel",
    edgeLabel: "2.7% edge",
    maxWin: "36x",
    stateful: false,
    sortOrder: 21,
  },
  {
    key: "baccarat",
    name: "Baccarat",
    tagline: "Player, Banker or Tie. The drawing rules play themselves.",
    kind: "solo",
    category: "table",
    gradient: ["#b91c1c", "#7c2d12"],
    icon: "cardFan",
    edgeLabel: "1.06% edge",
    maxWin: "9x",
    stateful: false,
    sortOrder: 22,
  },
  {
    key: "video-poker",
    name: "Jacks or Better",
    tagline: "9/6 paytable. Hold what matters, draw the rest.",
    kind: "solo",
    category: "table",
    gradient: ["#2563eb", "#1e1b4b"],
    icon: "crown",
    edgeLabel: "0.46% edge",
    maxWin: "800x",
    stateful: true,
    sortOrder: 23,
  },

  /* --------------------------------------------------------------- slots -- */
  {
    key: "slots",
    name: "Sunset Reels",
    tagline: "Five reels, twenty lines, wilds and a free-spin round.",
    kind: "solo",
    category: "slots",
    gradient: ["#f43f5e", "#a855f7"],
    icon: "slotMachine",
    edgeLabel: "5% edge",
    maxWin: "360x",
    stateful: false,
    sortOrder: 40,
  },

  /* ------------------------------------------------------------- instant -- */
  {
    key: "coinflip",
    name: "Coin Flip",
    tagline: "Heads or tails, and let it ride as far as your nerve goes.",
    kind: "solo",
    category: "instant",
    gradient: ["#eab308", "#a16207"],
    icon: "coin",
    edgeLabel: "1% edge",
    maxWin: "unbounded",
    stateful: true,
    sortOrder: 50,
  },

  /* ---------------------------------------------------------------- live -- */
  {
    key: "live-roulette",
    name: "Live Roulette",
    tagline: "One wheel, one spin, everybody's chips on the same felt.",
    kind: "live",
    category: "live",
    gradient: ["#dc2626", "#4c1d95"],
    icon: "wheel",
    edgeLabel: "2.7% edge",
    maxWin: "36x",
    stateful: false,
    sortOrder: 10,
  },
  {
    key: "holdem",
    name: "Texas Hold'em",
    tagline: "Real tables, real opponents. The house only takes rake.",
    kind: "live",
    category: "live",
    gradient: ["#047857", "#052e16"],
    icon: "club",
    edgeLabel: "3% rake, capped",
    maxWin: "the pot",
    stateful: false,
    sortOrder: 11,
  },
  {
    key: "live-blackjack",
    name: "Live Blackjack",
    tagline: "Shared shoe, shared dealer, up to five seats.",
    kind: "live",
    category: "live",
    gradient: ["#15803d", "#14532d"],
    icon: "chips",
    edgeLabel: "0.5% edge",
    maxWin: "3x",
    stateful: false,
    sortOrder: 12,
  },
];

export const GAMES_BY_KEY: Record<string, GameMeta> = Object.fromEntries(
  GAMES.map((game) => [game.key, game]),
);

/** Games that are gone, for the bets people made on them. */
const RETIRED: Record<string, string> = { scratch: "Scratch Cards" };

export const gameName = (key: string): string => GAMES_BY_KEY[key]?.name ?? RETIRED[key] ?? key;

export const SOLO_GAMES = GAMES.filter((game) => game.kind === "solo");
export const LIVE_GAMES = GAMES.filter((game) => game.kind === "live");

export const CATEGORY_LABELS: Record<GameCategory, string> = {
  originals: "Originals",
  table: "Table Games",
  slots: "Slots",
  instant: "Instant Win",
  live: "Live Multiplayer",
};

/** The route a tile links to. Live games have bespoke pages; solo games share one. */
export function gameHref(game: GameMeta): string {
  return game.kind === "live" ? `/live/${game.key}` : `/play/${game.key}`;
}

/** "up to 5,000,000×" */
export function maxWinLabel({ maxWin }: GameMeta): string {
  if (maxWin === "unbounded") return "no limit";
  const times = /^(\d+)x$/.exec(maxWin);
  return `up to ${times ? `${Number(times[1]).toLocaleString("en-US")}×` : maxWin}`;
}
