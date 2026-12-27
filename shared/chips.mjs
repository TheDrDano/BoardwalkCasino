/**
 * Chip arithmetic.
 *
 * ============================================================================
 * BALANCES ARE INTEGER CREDITS. NEVER FLOATS. NOT EVEN FOR PLAY MONEY.
 * ============================================================================
 *
 * 1 chip = 100 credits, and every balance, bet, payout and ledger row in this
 * product is an integer number of credits.
 *
 * The reason is not precision for its own sake — it is that a casino multiplies
 * constantly. A 0.5x baccarat tie refund, a 2.4x plinko bucket, a 1.87x crash
 * cashout: in floating point those accumulate error, and the error is visible
 * because the ledger is summed. `0.1 + 0.2 !== 0.3` becomes a balance that
 * disagrees with the sum of its own transactions, and the first person to
 * notice is a player who thinks they have been robbed. Integers cannot drift.
 *
 * Multipliers are still floats — a 1.87x cashout is a real number — but the
 * result is rounded to a whole credit IMMEDIATELY, once, by `applyMultiplier`.
 * Nothing else in the codebase may do that arithmetic itself.
 */

/**
 * Credits in one token.
 *
 * ============================================================================
 * ONE. THE TOKEN *IS* THE UNIT — THERE ARE NO FRACTIONS ANYWHERE.
 * ============================================================================
 *
 * This was 100, giving two decimal places of sub-token precision. That bought
 * nothing anyone wanted and cost legibility everywhere: balances read as
 * "5,830.00", stakes as "12.50", and a scrolling bet feed became a column of
 * trailing zeroes nobody parses.
 *
 * The integer discipline is unchanged and still the important part — every
 * balance, stake and payout is a whole number of these, and float money is
 * still a bug. Only the size of the unit changed.
 *
 * The trade is granularity: a 1.98x payout on a 1-token bet now floors to 1
 * rather than paying 1.98. That is why the minimum bet is 10 tokens — at that
 * size the rounding is under half a percent and the house edge still lands
 * where the RTP simulation says it does.
 */
export const CREDITS_PER_CHIP = 1;

/** Every new account starts here. */
export const STARTING_BALANCE = 5_000 * CREDITS_PER_CHIP;

/**
 * The smallest bet any game accepts.
 *
 * Not a UI nicety: it is what keeps the payout rounding negligible now that a
 * token is the smallest unit. Below about 10 tokens the floor on a fractional
 * multiplier starts eating a visible slice of the return.
 */
export const MIN_BET = 10 * CREDITS_PER_CHIP;

/** The daily top-up, for players who have run themselves dry. */
export const DAILY_BONUS = 1_000 * CREDITS_PER_CHIP;

/**
 * A broke player can always claim the daily bonus, but a player sitting on a
 * comfortable pile cannot farm it. Above this, the button says so.
 */
export const DAILY_BONUS_CEILING = 2_000 * CREDITS_PER_CHIP;

/**
 * @param {number} chips
 * @returns {number} credits
 */
export const toCredits = (chips) => Math.round(chips * CREDITS_PER_CHIP);

/**
 * @param {number} credits
 * @returns {number} chips, fractional
 */
export const toChips = (credits) => credits / CREDITS_PER_CHIP;

/**
 * Applies a payout multiplier to a stake and returns whole credits.
 *
 * ROUNDS DOWN, deliberately and consistently. Rounding to nearest would hand
 * the player half a credit on average per settled bet, which on a game like
 * dice at ~3 bets a second is a measurable leak in the house edge the game is
 * supposed to have. Half a credit is 1/200th of a chip; nobody notices the
 * floor, and the books stay honest.
 *
 * The epsilon only undoes floating-point error: 11 * (15 / 11) is 14.999999999999998, and
 * 100 * 1.15 is 114.99999999999999. Without it, those paid a whole token too little.
 *
 * @param {number} stakeCredits
 * @param {number} multiplier
 * @returns {number} credits
 */
export function applyMultiplier(stakeCredits, multiplier) {
  if (!Number.isFinite(multiplier) || multiplier <= 0) return 0;
  return Math.floor(stakeCredits * multiplier + 1e-6);
}

/**
 * Human formatting. `1234567` credits reads as "12,345.67".
 *
 * @param {number} credits
 * @param {{ compact?: boolean }} [options]
 * @returns {string}
 */
export function formatChips(credits, options = {}) {
  const chips = credits / CREDITS_PER_CHIP;

  if (options.compact && Math.abs(chips) >= 10_000) {
    return new Intl.NumberFormat("en-US", {
      notation: "compact",
      maximumFractionDigits: 1,
    }).format(chips);
  }

  // WHOLE TOKENS ONLY. Nothing in the system can produce a fraction any more,
  // and rounding here as well means a stray float from somewhere new shows up
  // as a wrong number rather than as "1234.5600000001".
  return new Intl.NumberFormat("en-US", { maximumFractionDigits: 0 }).format(Math.round(chips));
}

/**
 * Parses a player-typed stake into credits. Returns null for anything that is
 * not a positive amount — the caller decides whether that is an error or just
 * an empty box.
 *
 * @param {string} input
 * @returns {number | null}
 */
export function parseChips(input) {
  const cleaned = input.replace(/[,\s]/g, "");
  if (!/^\d*\.?\d*$/.test(cleaned) || cleaned === "" || cleaned === ".") return null;
  const chips = Number(cleaned);
  if (!Number.isFinite(chips) || chips <= 0) return null;
  return toCredits(chips);
}

/**
 * @param {number} multiplier
 * @returns {string} "1.87x"
 */
export const formatMultiplier = (multiplier) => `${multiplier.toFixed(2)}x`;
