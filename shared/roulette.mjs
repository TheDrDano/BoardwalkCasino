/**
 * Roulette: the wheel, the layout and what every bet pays.
 *
 * Shared by the solo game, the live table and the felt in the browser, so a bet can
 * never pay differently depending on which page it was placed from.
 *
 * European wheel, single zero. The American double zero takes the edge from 2.70% to
 * 5.26% for a game that looks the same on screen.
 */

/** @typedef {{ type: string, numbers: number[], index?: number, amount: number }} RouletteBet */

export const POCKETS = 37;

export const RED_NUMBERS = new Set([
  1, 3, 5, 7, 9, 12, 14, 16, 18, 19, 21, 23, 25, 27, 30, 32, 34, 36,
]);

/** The physical order of the pockets, clockwise from zero. */
export const WHEEL_ORDER = [
  0, 32, 15, 19, 4, 21, 2, 25, 17, 34, 6, 27, 13, 36, 11, 30, 8, 23, 10, 5, 24, 16, 33, 1, 20, 14,
  31, 9, 22, 18, 29, 7, 28, 12, 35, 3, 26,
];

/** What a winning bet returns, stake included: 36 for a single number, not 35. */
export const RETURNS = {
  straight: 36,
  split: 18,
  street: 12,
  corner: 9,
  sixline: 6,
  column: 3,
  dozen: 3,
  red: 2,
  black: 2,
  odd: 2,
  even: 2,
  low: 2,
  high: 2,
};

/** Distinct spots one player can cover in a spin. */
export const MAX_BETS = 60;

/** @param {number} pocket @returns {"green" | "red" | "black"} */
export const pocketColor = (pocket) =>
  pocket === 0 ? "green" : RED_NUMBERS.has(pocket) ? "red" : "black";

const range = (/** @type {number} */ from, /** @type {number} */ count) =>
  Array.from({ length: count }, (_, i) => from + i);
const ONE_TO_36 = range(1, 36);

/** Every inside bet that exists on the layout, keyed by type and sorted numbers. */
const INSIDE = (() => {
  /** @type {Set<string>} */
  const spots = new Set();
  const add = (/** @type {string} */ type, /** @type {number[]} */ numbers) =>
    spots.add(`${type}:${numbers.join(",")}`);

  for (const n of range(0, 37)) add("straight", [n]);
  for (const n of ONE_TO_36) {
    const row = (n - 1) % 3; // 0 is the bottom row of the felt: 1, 4, 7...
    if (row < 2) add("split", [n, n + 1]);
    if (n <= 33) add("split", [n, n + 3]);
    if (row < 2 && n <= 33) add("corner", [n, n + 1, n + 3, n + 4]);
    if (row === 0) add("street", [n, n + 1, n + 2]);
    if (row === 0 && n <= 31) add("sixline", range(n, 6));
  }
  // Around the zero.
  for (const n of [1, 2, 3]) add("split", [0, n]);
  add("street", [0, 1, 2]);
  add("street", [0, 2, 3]);
  add("corner", [0, 1, 2, 3]);
  return spots;
})();

/**
 * The pockets a bet covers, or null when there is no such spot on the layout.
 *
 * Checked on the server too. A "split" on 5 alone would otherwise be accepted and pay half
 * of what a straight-up on 5 does.
 *
 * @param {{ type: string, numbers?: number[], index?: number }} bet
 * @returns {number[] | null}
 */
export function coversFor(bet) {
  switch (bet.type) {
    case "straight":
    case "split":
    case "street":
    case "corner":
    case "sixline": {
      const numbers = [...(bet.numbers ?? [])].sort((a, b) => a - b);
      return INSIDE.has(`${bet.type}:${numbers.join(",")}`) ? numbers : null;
    }
    case "column":
      return bet.index === 0 || bet.index === 1 || bet.index === 2
        ? ONE_TO_36.filter((n) => (n - 1) % 3 === bet.index)
        : null;
    case "dozen":
      return bet.index === 0 || bet.index === 1 || bet.index === 2
        ? range(bet.index * 12 + 1, 12)
        : null;
    case "red":
      return ONE_TO_36.filter((n) => RED_NUMBERS.has(n));
    case "black":
      return ONE_TO_36.filter((n) => !RED_NUMBERS.has(n));
    case "odd":
      return ONE_TO_36.filter((n) => n % 2 === 1);
    case "even":
      return ONE_TO_36.filter((n) => n % 2 === 0);
    case "low":
      return range(1, 18);
    case "high":
      return range(19, 18);
    default:
      return null;
  }
}

/**
 * Identifies a spot on the layout, so chips on the same spot stack.
 * @param {{ type: string, numbers?: number[], index?: number }} bet
 * @returns {string}
 */
export const betKey = (bet) =>
  `${bet.type}:${[...(bet.numbers ?? [])].sort((a, b) => a - b).join(",")}:${bet.index ?? ""}`;

/**
 * Combines chips on the same spot into one bet.
 * @param {RouletteBet[]} bets
 * @returns {RouletteBet[]}
 */
export function mergeBets(bets) {
  /** @type {Map<string, RouletteBet>} */
  const spots = new Map();
  for (const bet of bets) {
    const key = betKey(bet);
    const there = spots.get(key);
    if (there) there.amount += bet.amount;
    else spots.set(key, { ...bet });
  }
  return [...spots.values()];
}

/** @param {Array<{ amount: number }>} bets */
export const totalStaked = (bets) => bets.reduce((sum, bet) => sum + bet.amount, 0);

/**
 * Settles a spin. Zero loses every outside bet: no "en prison" and no half back, because
 * those are table variants with a different edge from the 2.70% on the tile.
 *
 * @param {RouletteBet[]} bets
 * @param {number} pocket
 */
export function settleSpin(bets, pocket) {
  let totalReturn = 0;

  const results = bets.map((bet) => {
    const won = (coversFor(bet) ?? []).includes(pocket);
    const payout = won ? bet.amount * RETURNS[/** @type {keyof typeof RETURNS} */ (bet.type)] : 0;
    totalReturn += payout;
    return { ...bet, won, payout };
  });

  return { totalStake: totalStaked(bets), totalReturn, results };
}
