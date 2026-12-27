/**
 * Cards, hand values and a poker evaluator.
 *
 * Plain .mjs for the same reason as fair.mjs: the Next app and the realtime
 * service both need it, and only one of them has a build step.
 *
 * ============================================================================
 * CARD REPRESENTATION
 * ============================================================================
 *
 * A card is an integer 0..51.
 *
 *   rank = card % 13     0 = Two,  8 = Ten,  9 = J, 10 = Q, 11 = K, 12 = Ace
 *   suit = (card / 13)|0  0 = ♠,   1 = ♥,    2 = ♦,  3 = ♣
 *
 * Integers rather than objects because a shuffle is then just a permutation of
 * 0..51 straight out of fair.shuffle(), with no mapping step that could
 * accidentally differ between the server and the verifier.
 */

export const RANKS = ["2", "3", "4", "5", "6", "7", "8", "9", "10", "J", "Q", "K", "A"];
export const SUITS = ["S", "H", "D", "C"];
export const SUIT_GLYPHS = ["♠", "♥", "♦", "♣"];

/** @param {number} card @returns {number} 0..12 */
export const rankOf = (card) => card % 13;

/** @param {number} card @returns {number} 0..3 */
export const suitOf = (card) => Math.floor(card / 13);

/** @param {number} card @returns {boolean} */
export const isRed = (card) => suitOf(card) === 1 || suitOf(card) === 2;

/**
 * "AS", "10H" — the wire format. Compact, and unambiguous when logged.
 * @param {number} card
 * @returns {string}
 */
export const cardCode = (card) => `${RANKS[rankOf(card)]}${SUITS[suitOf(card)]}`;

/**
 * @param {number} card
 * @returns {string} "A♠"
 */
export const cardLabel = (card) => `${RANKS[rankOf(card)]}${SUIT_GLYPHS[suitOf(card)]}`;

/* -------------------------------------------------------------------------- */
/* Blackjack                                                                   */
/* -------------------------------------------------------------------------- */

/**
 * The value of a blackjack hand, with aces already softened as far as needed.
 *
 * Aces count 11 until that busts, then 1. Counting each ace independently is
 * the classic bug: A-A-9 is 21, not 31 and not 12.
 *
 * @param {number[]} cards
 * @returns {{ total: number, soft: boolean, blackjack: boolean, busted: boolean }}
 */
export function handValue(cards) {
  let total = 0;
  let aces = 0;

  for (const card of cards) {
    const rank = rankOf(card);
    if (rank === 12) {
      aces += 1;
      total += 11;
    } else if (rank >= 8) {
      // Ten, J, Q, K
      total += 10;
    } else {
      total += rank + 2;
    }
  }

  // Demote aces one at a time, only as far as required.
  let softAces = aces;
  while (total > 21 && softAces > 0) {
    total -= 10;
    softAces -= 1;
  }

  return {
    total,
    soft: softAces > 0,
    blackjack: cards.length === 2 && total === 21,
    busted: total > 21,
  };
}

/* -------------------------------------------------------------------------- */
/* Baccarat                                                                    */
/* -------------------------------------------------------------------------- */

/**
 * Baccarat counts tens and faces as zero and works modulo 10.
 * @param {number[]} cards
 * @returns {number} 0..9
 */
export function baccaratValue(cards) {
  let total = 0;
  for (const card of cards) {
    const rank = rankOf(card);
    // rank 0 = Two ... rank 12 = Ace. Ace is 1; T/J/Q/K are 0.
    const pip = rank === 12 ? 1 : rank >= 8 ? 0 : rank + 2;
    total += pip;
  }
  return total % 10;
}

/* -------------------------------------------------------------------------- */
/* Poker                                                                       */
/* -------------------------------------------------------------------------- */

export const HAND_NAMES = [
  "High Card",
  "Pair",
  "Two Pair",
  "Three of a Kind",
  "Straight",
  "Flush",
  "Full House",
  "Four of a Kind",
  "Straight Flush",
  "Royal Flush",
];

/**
 * Scores exactly five cards.
 *
 * The score is a single comparable integer: category in the high digits, then
 * the tiebreak ranks in descending significance, base 13. Two hands compare
 * correctly with `>` and nothing else is needed — which matters because side
 * pots in Hold'em compare a lot of hands.
 *
 * @param {number[]} five
 * @returns {number}
 */
function scoreFive(five) {
  const ranks = five.map(rankOf).sort((a, b) => b - a);
  const suits = five.map(suitOf);

  const flush = suits.every((s) => s === suits[0]);

  /** @type {Map<number, number>} */
  const counts = new Map();
  for (const r of ranks) counts.set(r, (counts.get(r) ?? 0) + 1);

  // Sort by count first, then by rank — so a full house's trips outrank its
  // pair regardless of which is the higher card.
  const grouped = [...counts.entries()].sort((a, b) => b[1] - a[1] || b[0] - a[0]);

  const distinct = grouped.map(([r]) => r);
  const shape = grouped.map(([, c]) => c);

  // Straights. The wheel (A-2-3-4-5) is the special case: the ace plays LOW,
  // so it is ranked as a five-high straight and loses to 6-5-4-3-2.
  let straight = false;
  let straightHigh = -1;
  if (counts.size === 5) {
    if (ranks[0] - ranks[4] === 4) {
      straight = true;
      straightHigh = ranks[0];
    } else if (ranks[0] === 12 && ranks[1] === 3 && ranks[4] === 0) {
      straight = true;
      straightHigh = 3; // five-high
    }
  }

  /**
   * @param {number} category
   * @param {number[]} tiebreak
   */
  const pack = (category, tiebreak) => {
    let value = category;
    for (let i = 0; i < 5; i += 1) value = value * 13 + (tiebreak[i] ?? 0);
    return value;
  };

  if (straight && flush) {
    // Royal is just the ace-high straight flush; it scores identically and is
    // named differently only for the celebration.
    return pack(straightHigh === 12 ? 9 : 8, [straightHigh]);
  }
  if (shape[0] === 4) return pack(7, distinct);
  if (shape[0] === 3 && shape[1] === 2) return pack(6, distinct);
  if (flush) return pack(5, ranks);
  if (straight) return pack(4, [straightHigh]);
  if (shape[0] === 3) return pack(3, distinct);
  if (shape[0] === 2 && shape[1] === 2) return pack(2, distinct);
  if (shape[0] === 2) return pack(1, distinct);
  return pack(0, ranks);
}

/** All 5-card combinations of an array, as index tuples. */
const COMBOS_5 = (() => {
  /** @type {Record<number, number[][]>} */
  const cache = {};
  return (/** @type {number} */ n) => {
    if (cache[n]) return cache[n];
    /** @type {number[][]} */
    const out = [];
    for (let a = 0; a < n - 4; a += 1)
      for (let b = a + 1; b < n - 3; b += 1)
        for (let c = b + 1; c < n - 2; c += 1)
          for (let d = c + 1; d < n - 1; d += 1)
            for (let e = d + 1; e < n; e += 1) out.push([a, b, c, d, e]);
    cache[n] = out;
    return out;
  };
})();

/**
 * The best five-card hand out of five, six or seven cards.
 *
 * Brute force over the 21 combinations of seven. A lookup table would be
 * faster, but a showdown happens a few times a minute per table and a table of
 * 133,784,560 entries is not worth carrying to save microseconds nobody can
 * perceive.
 *
 * @param {number[]} cards 5..7 cards
 * @returns {{ score: number, name: string, best: number[] }}
 */
export function evaluate(cards) {
  if (cards.length < 5) throw new Error(`evaluate needs at least 5 cards, got ${cards.length}`);

  let bestScore = -1;
  /** @type {number[]} */
  let bestCards = [];

  for (const combo of COMBOS_5(cards.length)) {
    const five = combo.map((i) => cards[i]);
    const score = scoreFive(five);
    if (score > bestScore) {
      bestScore = score;
      bestCards = five;
    }
  }

  const category = Math.floor(bestScore / 13 ** 5);
  return { score: bestScore, name: HAND_NAMES[category], best: bestCards };
}

/**
 * Jacks-or-Better video poker. Returns the paytable key, or null for a loss.
 *
 * Its categories do NOT line up with `evaluate` — a pair only pays from jacks
 * up, and four aces pays differently from four sixes in most paytables. Scoring
 * it separately keeps that from leaking into the Hold'em comparison.
 *
 * @param {number[]} five
 * @returns {string | null}
 */
export function videoPokerCategory(five) {
  const { score } = { score: scoreFive(five) };
  const category = Math.floor(score / 13 ** 5);
  const ranks = five.map(rankOf);

  /** @type {Map<number, number>} */
  const counts = new Map();
  for (const r of ranks) counts.set(r, (counts.get(r) ?? 0) + 1);

  switch (category) {
    case 9:
      return "royalFlush";
    case 8:
      return "straightFlush";
    case 7:
      return "fourOfAKind";
    case 6:
      return "fullHouse";
    case 5:
      return "flush";
    case 4:
      return "straight";
    case 3:
      return "threeOfAKind";
    case 2:
      return "twoPair";
    case 1: {
      // Jacks or better only. rank 9 = J.
      const pairRank = [...counts.entries()].find(([, c]) => c === 2)?.[0] ?? -1;
      return pairRank >= 9 ? "jacksOrBetter" : null;
    }
    default:
      return null;
  }
}
