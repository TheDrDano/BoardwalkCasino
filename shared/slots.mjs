/**
 * The Sunset Reels symbol table and layout constants.
 *
 * ============================================================================
 * SHARED BECAUSE THE PAYTABLE IS RENDERED TO THE PLAYER.
 * ============================================================================
 *
 * The engine (src/server/games/slots.ts) starts with `import "server-only"`,
 * which is exactly right — it keeps the reel strips and the scoring off the
 * client. But the paytable is not a secret: it is the thing a player is
 * entitled to read before they spin.
 *
 * Restating those numbers in the board would create a second source of truth
 * for what the machine pays, and the copy that goes stale is always the one the
 * player is looking at. So the values live here, in plain .mjs that both sides
 * import — the same arrangement as shared/fair.mjs.
 *
 * The STRIPS stay in the engine. Those are how often each symbol comes up,
 * which is not the player's business and would let anyone compute the next
 * spin from a stop position.
 */

export const REELS = 5;
export const ROWS = 3;
export const LINES = 20;

/** Every win during the free-spin round is tripled. */
export const FREE_SPIN_MULTIPLIER = 3;

/**
 * Pays are PER LINE, indexed by how many of the symbol landed.
 *
 * Each line carries 1/20th of the stake, so a player's actual return is
 * `pays[count] / LINES` times what they bet — which is the number the board
 * shows, because it is the one that means anything.
 */
export const SYMBOLS = [
  { key: "diamond", label: "Diamond", pays: [0, 0, 60, 480, 2400] },
  { key: "seven", label: "Seven", pays: [0, 0, 36, 192, 960] },
  { key: "bell", label: "Bell", pays: [0, 0, 24, 96, 480] },
  { key: "star", label: "Star", pays: [0, 0, 14, 60, 240] },
  { key: "cherry", label: "Cherry", pays: [0, 0, 10, 36, 144] },
  // Four-of-a-kind minimum: the 0 in the three-symbol slot is load-bearing, and
  // the reason is written up in the engine.
  { key: "lemon", label: "Lemon", pays: [0, 0, 0, 28, 115] },
  { key: "grape", label: "Grapes", pays: [0, 0, 0, 22, 88] },
  { key: "wild", label: "Wild", pays: [0, 0, 72, 600, 4800] },
  { key: "scatter", label: "Scatter", pays: [0, 0, 2, 5, 20] },
];

export const WILD = 7;
export const SCATTER = 8;
