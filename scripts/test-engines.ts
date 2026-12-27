/**
 * The engine harness.
 *
 *   npm run test:engines
 *
 * ============================================================================
 * THIS IS AN RTP SIMULATION, NOT A UNIT TEST SUITE.
 * ============================================================================
 *
 * A casino engine can be wrong in a way no unit test catches: every individual
 * round looks plausible, the code throws nothing, and the only symptom is that
 * over a hundred thousand rounds the house takes 9% instead of the 1% printed
 * on the tile. Or, worse, pays out 103% and quietly hands the bank away.
 *
 * So the main check here is statistical: run each game many thousands of times
 * against real seeds and assert the realised return sits inside a band around
 * its advertised edge. That is the check that would have caught the crash-curve
 * bug (`npm run verify:fair` did catch that one, the same way).
 *
 * Alongside it are hard assertions for the rules that are easy to get subtly
 * wrong and impossible to see in aggregate — blackjack's soft aces, baccarat's
 * drawing tableau, poker's wheel straight, side-pot construction.
 */

import { createRng } from "@/server/games/types";
import { getInstantEngine, getStatefulEngine, SOLO_GAME_KEYS } from "@/server/games/registry";
import { GAMES_BY_KEY } from "@/lib/games";
import { newServerSeed } from "@shared/fair.mjs";
import { evaluate, handValue, baccaratValue } from "@shared/cards.mjs";
import { drawWinners, splitPrizes, TICKET_COST, ticketsFor } from "@shared/rewards.mjs";

let failures = 0;
let checks = 0;

function check(name: string, ok: boolean, detail = "") {
  checks += 1;
  if (!ok) {
    failures += 1;
    console.error(`  FAIL  ${name}${detail ? ` — ${detail}` : ""}`);
  }
}

function section(title: string) {
  console.log(`\n${title}`);
}

/* -------------------------------------------------------------------------- */
/* Card and hand rules                                                         */
/* -------------------------------------------------------------------------- */

section("Card rules");

// rank = card % 13 (0 = Two … 12 = Ace); suit = floor(card / 13).
const card = (rank: number, suit: number) => suit * 13 + rank;
const ACE = 12, KING = 11, QUEEN = 10, JACK = 9, TEN = 8, NINE = 7, FIVE = 3, FOUR = 2, THREE = 1, TWO = 0;

check("A-A-9 is 21, not 31 or 12", handValue([card(ACE, 0), card(ACE, 1), card(NINE, 2)]).total === 21);
check("A-A-9 is soft", handValue([card(ACE, 0), card(ACE, 1), card(NINE, 2)]).soft === true);
check("A-K is blackjack", handValue([card(ACE, 0), card(KING, 1)]).blackjack === true);
check(
  "A-9-9 demotes one ace only",
  handValue([card(ACE, 0), card(NINE, 1), card(NINE, 2)]).total === 19,
);
check(
  "three aces plus a nine is 12",
  handValue([card(ACE, 0), card(ACE, 1), card(ACE, 2), card(NINE, 3)]).total === 12,
);
check("K-Q-J is 30 and busted", handValue([card(KING, 0), card(QUEEN, 1), card(JACK, 2)]).busted);

// Baccarat counts tens/faces as zero, modulo 10.
check("baccarat K+9 is 9", baccaratValue([card(KING, 0), card(NINE, 1)]) === 9);
check("baccarat 9+9 is 8 (mod 10)", baccaratValue([card(NINE, 0), card(NINE, 1)]) === 8);
check("baccarat A+K is 1", baccaratValue([card(ACE, 0), card(KING, 1)]) === 1);

section("Poker evaluator");

const royal = [card(ACE, 0), card(KING, 0), card(QUEEN, 0), card(JACK, 0), card(TEN, 0)];
const wheel = [card(ACE, 0), card(TWO, 1), card(THREE, 2), card(FOUR, 3), card(FIVE, 0)];
const sixHigh = [card(TWO, 0), card(THREE, 1), card(FOUR, 2), card(FIVE, 3), card(4, 0)];

check("royal flush named", evaluate(royal).name === "Royal Flush", evaluate(royal).name);
check("wheel is a straight", evaluate(wheel).name === "Straight", evaluate(wheel).name);
// THE WHEEL IS THE LOWEST STRAIGHT. Ace plays low, so 6-high beats it.
check("6-high straight beats the wheel", evaluate(sixHigh).score > evaluate(wheel).score);

const quads = [card(NINE, 0), card(NINE, 1), card(NINE, 2), card(NINE, 3), card(TWO, 0)];
const boat = [card(NINE, 0), card(NINE, 1), card(NINE, 2), card(TWO, 1), card(TWO, 0)];
check("quads beat a full house", evaluate(quads).score > evaluate(boat).score);

// Seven cards: must find the best five.
const sevenCard = [...royal, card(TWO, 1), card(THREE, 2)];
check("best five of seven found", evaluate(sevenCard).name === "Royal Flush");

/* -------------------------------------------------------------------------- */
/* Sweepstakes selection                                                       */
/* -------------------------------------------------------------------------- */

section("Sweepstakes");

// Stated against TICKET_COST rather than a hardcoded figure, so a change to
// the ticket price updates the expectation instead of breaking the test.
check("one ticket at exactly the ticket price", ticketsFor(TICKET_COST) === 1);
check("no ticket just below it", ticketsFor(TICKET_COST - 1) === 0);
check("ten tickets at ten times the price", ticketsFor(TICKET_COST * 10) === 10);

const entries = [
  { userId: "a", tickets: 90 },
  { userId: "b", tickets: 9 },
  { userId: "c", tickets: 1 },
];

// Without replacement: three places must be three DIFFERENT people.
const drawn = drawWinners(entries, [0.5, 0.5, 0.5], 3);
check("three places go to three distinct entrants", new Set(drawn.map((w) => w.userId)).size === 3);
check("places are numbered 1..3", drawn.map((w) => w.place).join(",") === "1,2,3");

// Fewer entrants than places: the advertised pool is still fully paid.
const prizes = splitPrizes(100_000, [5_000, 3_000, 2_000], 2);
check(
  "undrawn places redistribute, pool fully paid",
  prizes.reduce((a: number, b: number) => a + b, 0) === 100_000,
);

// Weighting is real: over many draws the 90-ticket entrant should win most.
let aWins = 0;
for (let i = 0; i < 2_000; i += 1) {
  const winner = drawWinners(entries, [i / 2_000], 1)[0];
  if (winner.userId === "a") aWins += 1;
}
check(
  "weighting favours more tickets (~90%)",
  aWins / 2_000 > 0.85 && aWins / 2_000 < 0.95,
  `${((aWins / 2_000) * 100).toFixed(1)}%`,
);

/* -------------------------------------------------------------------------- */
/* Engine coverage                                                             */
/* -------------------------------------------------------------------------- */

section("Engine coverage");

for (const key of SOLO_GAME_KEYS) {
  check(`${key} is in the catalogue`, Boolean(GAMES_BY_KEY[key]), "missing from src/lib/games.ts");
}

/* -------------------------------------------------------------------------- */
/* RTP simulation                                                              */
/* -------------------------------------------------------------------------- */

section("Return to player (the real check)");

const STAKE = 10_000; // 100 tokens

/** Default inputs per game, and the RTP band each should land in. */
const SIMS: Record<
  string,
  { input: unknown; rounds: number; min: number; max: number; edgeBp?: number }
> = {
  // Engines that price from houseEdgeBp: expect ~99%.
  dice: { input: { target: 50, direction: "under" }, rounds: 120_000, min: 0.975, max: 1.005 },
  limbo: { input: { target: 2 }, rounds: 120_000, min: 0.96, max: 1.02 },
  // Paytable-priced engines carry their edge in the table; edgeBp is 0.
  // The upper bound was 1.0, which sat about 0.8pp above plinko's own mean of
  // ~99.2% — so an ordinary run landing at 100.1% failed a game nobody had
  // touched. A 1000x top prize means the tail moves the average around by half
  // a point run to run; measured across five runs the spread was 98.75-100.14.
  // 1.015 is roughly four standard errors above the mean, which keeps a real
  // paytable break visible without crying wolf.
  plinko: { input: { rows: 16, risk: "medium" }, rounds: 200_000, min: 0.95, max: 1.015, edgeBp: 0 },
  roulette: {
    input: { bets: [{ type: "red", numbers: [], amount: STAKE }] },
    rounds: 150_000,
    min: 0.955,
    max: 0.985,
    edgeBp: 0,
  },
  baccarat: {
    input: { bets: { player: 0, banker: STAKE, tie: 0, playerPair: 0, bankerPair: 0 } },
    rounds: 120_000,
    min: 0.975,
    max: 1.0,
    edgeBp: 0,
  },
  // Bands are deliberately TIGHT around the calibrated values (see
  // scripts/calibrate.ts). A loose band is how a broken paytable ships: the
  // first version of these two measured 45.7% and 525%, and a 0.85-1.00 band
  // would have caught the first and missed nothing about the second.
  slots: { input: {}, rounds: 200_000, min: 0.93, max: 0.97, edgeBp: 0 },
  scratch: { input: {}, rounds: 200_000, min: 0.94, max: 0.99, edgeBp: 0 },
};

for (const [key, sim] of Object.entries(SIMS)) {
  const engine = getInstantEngine(key);
  if (!engine) {
    check(`${key} engine exists`, false);
    continue;
  }

  const serverSeed = newServerSeed();
  const clientSeed = "rtp-harness";
  const edgeBp = sim.edgeBp ?? 100;

  let staked = 0;
  let returned = 0;
  let best = 0;

  const parsed = engine.parse(sim.input);

  for (let nonce = 1; nonce <= sim.rounds; nonce += 1) {
    const rng = createRng(serverSeed, clientSeed, nonce);
    const result = engine.play(parsed, rng, { houseEdgeBp: edgeBp, stake: STAKE });

    // Roulette/sicbo/baccarat stake the amounts inside `bets`, so the engine's
    // multiplier is relative to that total rather than to STAKE.
    const totalStake = (result.detail.totalStake as number) ?? STAKE;

    staked += totalStake;
    returned += Math.floor(totalStake * result.multiplier);
    best = Math.max(best, result.multiplier);

    // Invariants that must hold on EVERY round, not just on average.
    if (result.multiplier < 0) {
      check(`${key} never pays a negative multiplier`, false, `nonce ${nonce}`);
      break;
    }
    if (!Number.isFinite(result.multiplier)) {
      check(`${key} multiplier is finite`, false, `nonce ${nonce}`);
      break;
    }
  }

  const rtp = returned / staked;
  const ok = rtp >= sim.min && rtp <= sim.max;

  console.log(
    `  ${ok ? "ok  " : "FAIL"}  ${key.padEnd(10)} RTP ${(rtp * 100).toFixed(2)}%` +
      `  (band ${(sim.min * 100).toFixed(1)}–${(sim.max * 100).toFixed(1)}%)` +
      `  best ${best.toFixed(2)}x  over ${sim.rounds.toLocaleString()} rounds`,
  );

  checks += 1;
  if (!ok) failures += 1;

  // An RTP above 100% is not a band failure, it is the bank being given away.
  if (rtp > 1) {
    console.error(`        ^ PAYS OUT MORE THAN IT TAKES IN. The paytable is wrong.`);
  }
}

/* -------------------------------------------------------------------------- */
/* Stateful engines                                                            */
/* -------------------------------------------------------------------------- */

section("Stateful engines");

for (const key of ["mines", "blackjack", "hilo", "video-poker", "coinflip", "ride-the-bus"]) {
  const engine = getStatefulEngine(key);
  if (!engine) {
    check(`${key} stateful engine exists`, false);
    continue;
  }

  const starts: Record<string, unknown> = {
    mines: { mines: 3 },
    blackjack: {},
    hilo: {},
    "video-poker": {},
    coinflip: { side: "heads" },
    "ride-the-bus": {},
  };

  let opened = 0;
  let settled = 0;
  let threw = 0;

  for (let nonce = 1; nonce <= 400; nonce += 1) {
    try {
      const rng = createRng(newServerSeed(), "stateful-harness", nonce);
      const step = engine.start(engine.parseStart(starts[key]) as never, rng, {
        houseEdgeBp: 100,
        stake: STAKE,
      });

      if (step.settled) settled += 1;
      else opened += 1;

      // `redact` must never leak the material that decides the round.
      const view = engine.redact(step.state);
      const json = JSON.stringify(view.state ?? {});

      if (!step.settled) {
        if (key === "blackjack" || key === "video-poker" || key === "war" || key === "hilo") {
          check(`${key} redact hides the deck`, !json.includes('"deck"') && !json.includes('"shoe"'));
        }
        if (key === "mines") {
          check(
            `${key} redact hides the mine layout while open`,
            !/"minePositions":\[/.test(json),
          );
        }
        if (key === "ride-the-bus") {
          check(`${key} redact hides the deck`, !json.includes('"deck"'));
        }
        if (key === "coinflip") {
          check(`${key} redact hides the server seed`, !json.includes("serverSeed"));
        }
      }
    } catch (error) {
      threw += 1;
      if (threw === 1) {
        check(`${key} start does not throw`, false, (error as Error).message);
      }
    }
  }

  console.log(`  ok    ${key.padEnd(12)} ${opened} open, ${settled} settled immediately, ${threw} threw`);
}

/* -------------------------------------------------------------------------- */
/* Ride the Bus: a stateful RTP run                                            */
/* -------------------------------------------------------------------------- */

section("Ride the Bus (per-stage pricing)");

{
  const engine = getStatefulEngine("ride-the-bus")!;
  const ROUNDS = 60_000;

  /**
   * MEASURED PER STAGE, NOT OVER THE WHOLE LADDER.
   *
   * The obvious test — ride to the top every time and check the compounded
   * return — is far too noisy to assert on. Only ~6% of rides clear all four
   * rungs, and those carry the entire tail, so 40,000 trials swung between
   * 92% and 101% across runs. A band wide enough never to flake would be wide
   * enough to miss a real mispricing, which is the worst of both.
   *
   * Each stage is an independent bet: stake 1, return the option's multiplier
   * if it comes in. That has bounded variance and converges quickly, and it
   * says WHICH rung is wrong rather than just that something is.
   */
  const staked = [0, 0, 0, 0];
  const returned = [0, 0, 0, 0];
  /** Sum of squared per-decision returns, for the standard error below. */
  const returnedSq = [0, 0, 0, 0];
  const reached = [0, 0, 0, 0, 0];

  for (let nonce = 1; nonce <= ROUNDS; nonce += 1) {
    const rng = createRng(newServerSeed(), "ride-stages", nonce);
    let step = engine.start({} as never, rng, { houseEdgeBp: 100, stake: STAKE });

    let stage = 0;
    let guard = 0;

    while (!step.settled && guard++ < 8) {
      const view = engine.redact(step.state);
      const odds = (
        view.state as {
          odds: { stage: string; options: Array<{ key: string; count: number; multiplier: number }> } | null;
        }
      ).odds;
      if (!odds) break;

      // Alternate which side is taken so both the likely and the unlikely
      // option are exercised — always taking the safest would only ever price
      // half of each rung.
      //
      // ZERO-COUNT OPTIONS ARE EXCLUDED, and that is a real distinction rather
      // than a convenience. Since these became selectable, a player CAN pick an
      // answer with no winning cards behind it; it is a guaranteed loss and the
      // button says so in red. But it is not a priced bet — there is no odds to
      // be right or wrong about — so including it here would drag a pricing
      // measurement down by ~9% and read as a mispricing. It is the opposite:
      // it is the one choice the game refuses to put a price on.
      const playable = odds.options.filter((option) => option.count > 0);
      if (playable.length === 0) break;

      const sorted = [...playable].sort((a, b) => b.count - a.count);
      const choice = nonce % 2 === 0 ? sorted[0] : sorted[sorted.length - 1];

      staked[stage] += 1;

      step = engine.act(
        step.state,
        { action: odds.stage, pick: odds.stage === "suit" ? Number(choice.key) : choice.key } as never,
        { houseEdgeBp: 100, stake: STAKE },
      );

      // WIN/LOSS COMES FROM THE HISTORY, NOT FROM THE MULTIPLIER MOVING.
      //
      // The first version compared the redacted multiplier before and after.
      // That reads as sensible and is wrong: `redact` floors the multiplier to
      // two decimals for display, so a stage won at 1.0098x leaves the shown
      // value unchanged at 1.00 and the comparison scores it as a LOSS.
      //
      // It only misfires where multipliers sit near 1.0 — which is precisely
      // the safe side of high/low and inside/outside, and exactly the two rungs
      // the test then reported as mispriced at 91%. The engine was correct; the
      // measurement was not.
      const history = (engine.redact(step.state).state as {
        history: Array<{ won: boolean }>;
      }).history;
      if (history[history.length - 1]?.won) {
        returned[stage] += choice.multiplier;
        returnedSq[stage] += choice.multiplier * choice.multiplier;
      }

      stage += 1;
      reached[Math.min(stage, 4)] += 1;
    }
  }

  const names = ["colour", "high/low", "in/out", "suit"];
  let bad = 0;

  /**
   * THE BAND IS DERIVED FROM THE MEASUREMENT, NOT PICKED BY HAND.
   *
   * A fixed +/-3% band was wrong, and wrong in the way that matters: it flaked.
   * The four rungs are not equally noisy, because they do not pay the same or
   * get the same number of samples.
   *
   *   colour    ~1.98x, p~0.50, ~60,000 decisions  ->  s.e. ~0.4%
   *   suit      ~3.80x, p~0.26, ~9,000 decisions   ->  s.e. ~1.8%
   *
   * So +/-3% is 7 sigma on colour and barely 1.7 on suit — which failed roughly
   * one run in ten on nothing but luck. A test that cries wolf once a week
   * teaches everyone to re-run it, and then it is not a test.
   *
   * The standard error of a stage's RTP is `sqrt(E[x^2]/n - rtp^2) / sqrt(n)`
   * over the per-decision returns, so it is computed from what was actually
   * observed. Four sigma is about a 1-in-16,000 false alarm per stage, with a
   * 1% floor so a very tight stage still has to be visibly wrong to fail.
   *
   * BE HONEST ABOUT WHAT THIS CATCHES. Four sigma on the suit rung is about
   * +/-7%, because only ~9,000 rides reach it and it pays ~3.8x. That is a weak
   * check taken alone: a 5% mispricing there would pass. It is worth keeping
   * anyway, because all four rungs are priced by the same price() call from
   * the remaining deck, and the three rungs with tight bounds are what actually
   * constrain it -- a bug in shared pricing shows up on colour long before it
   * shows up here. Tightening it means more rides, and 60,000 already dominates
   * the runtime of this suite.
   */
  for (let i = 0; i < 4; i += 1) {
    if (staked[i] === 0) continue;

    const n = staked[i];
    const rtp = returned[i] / n;
    const variance = Math.max(0, returnedSq[i] / n - rtp * rtp);
    const stdError = Math.sqrt(variance / n);
    const tolerance = Math.max(0.01, 4 * stdError);

    // Centred on the target, not on 1.0: every rung carries the same 1% edge.
    const ok = Math.abs(rtp - 0.99) <= tolerance;
    if (!ok) bad += 1;

    console.log(
      `  ${ok ? "ok  " : "FAIL"}  ${names[i].padEnd(9)} RTP ${(rtp * 100).toFixed(2)}%  ` +
        `(99% +/- ${(tolerance * 100).toFixed(2)}%)  over ${n.toLocaleString()} decisions`,
    );
  }

  checks += 1;
  if (bad > 0) {
    failures += 1;
    console.error(`  ${bad} stage(s) mispriced`);
  }
}

/* -------------------------------------------------------------------------- */

console.log(
  `\n${failures === 0 ? "PASS" : "FAIL"}: ${checks - failures}/${checks} checks passed`,
);
process.exit(failures === 0 ? 0 : 1);
