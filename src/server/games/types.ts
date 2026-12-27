import "server-only";

import * as fair from "@shared/fair.mjs";

/**
 * The contract every solo game engine implements.
 *
 * ============================================================================
 * ENGINES ARE PURE. THEY TOUCH NO DATABASE AND HOLD NO STATE.
 * ============================================================================
 *
 * An engine is handed a seeded `Rng` and an input, and returns a multiplier
 * plus a detail blob. It never reads a balance, never writes a bet, never
 * decides whether the player can afford the stake. All of that is
 * `src/server/play.ts`, once, for every game.
 *
 * Two things fall out of that:
 *
 *  - The engines are trivially testable — same seeds in, same result out, with
 *    no database anywhere near the test.
 *  - There is exactly ONE place that moves chips. A game that settled its own
 *    bets would be a second implementation of the wallet rules, and the day
 *    those two disagree is the day the ledger stops balancing.
 */

/* -------------------------------------------------------------------------- */
/* Seeded randomness                                                           */
/* -------------------------------------------------------------------------- */

export type Seeds = { serverSeed: string; clientSeed: string; nonce: number };

export type Rng = {
  /** `count` floats in [0, 1). */
  floats(count: number): number[];
  /** `count` integers in [0, max). */
  ints(count: number, max: number): number[];
  /** A permutation of 0..n-1. */
  shuffle(n: number): number[];
  /** `k` distinct values from [0, n), ascending. */
  pick(n: number, k: number): number[];
  /** The heavy-tailed crash/limbo curve. */
  crashPoint(houseEdgeBp?: number): number;

  /**
   * The raw seeds behind this stream.
   *
   * Needed by games whose later requests must continue the SAME nonce's byte
   * stream after the round has been rehydrated from Postgres — Coin Flip's
   * streak is the one that requires it. Those engines persist these in their
   * state, so `redact` must be careful never to send `serverSeed` to a client
   * whose round is still open: it would reveal every flip still to come.
   *
   * Games that draw everything at `start` (which is most of them) have no
   * reason to touch this.
   */
  seeds: Seeds;
};

/**
 * Binds a seed triple into an `Rng`.
 *
 * ONE RNG PER ROUND, AND EVERY DRAW COMES OUT OF IT. An engine that reached for
 * `Math.random()` for "just the animation seed" would produce a round the
 * verifier cannot reproduce, and the failure is silent — the player only finds
 * out when they try to check a big win and the numbers don't match.
 */
export function createRng(serverSeed: string, clientSeed: string, nonce: number): Rng {
  return {
    floats: (count) => fair.floats(serverSeed, clientSeed, nonce, count),
    ints: (count, max) => fair.ints(serverSeed, clientSeed, nonce, count, max),
    shuffle: (n) => fair.shuffle(n, serverSeed, clientSeed, nonce),
    pick: (n, k) => fair.pick(n, k, serverSeed, clientSeed, nonce),
    crashPoint: (houseEdgeBp = 100) => fair.crashPoint(serverSeed, clientSeed, nonce, houseEdgeBp),
    seeds: { serverSeed, clientSeed, nonce },
  };
}

/* -------------------------------------------------------------------------- */
/* Engine shapes                                                               */
/* -------------------------------------------------------------------------- */

export type GameContext = {
  /** Basis points, from `game_configs`. 100 = 1%. */
  houseEdgeBp: number;
  /** Credits. Engines need it for games whose payout is not a flat multiplier. */
  stake: number;
};

export type InstantResult = {
  /** Payout multiplier applied to the stake. 0 is a loss, 1 is a push. */
  multiplier: number;
  /** Everything needed to re-render and re-verify the round. */
  detail: Record<string, unknown>;
};

/** A game that settles in a single request. */
export type InstantEngine<Input = unknown> = {
  key: string;
  stateful: false;
  /** Throws on invalid input; the route turns that into a 400. */
  parse(raw: unknown): Input;
  /**
   * What the bet costs, for games played by putting chips on a layout.
   *
   * There the chips ARE the stake, so whatever the client says the stake is gets ignored.
   * Games without this are charged the amount in the request.
   */
  stakeOf?(input: Input): number;
  play(input: Input, rng: Rng, ctx: GameContext): InstantResult;
};

/**
 * The public view of an in-progress round.
 *
 * `state` is what the client is allowed to see, which is NOT the stored state —
 * the stored state holds the whole shuffled deck, and handing that to the
 * browser would let a player read the next card before deciding to hit.
 * `redact` is what enforces the difference, and every stateful engine must
 * implement it.
 */
export type RoundView = {
  state: Record<string, unknown>;
  /** Cash-out multiplier available right now, if the game allows banking. */
  cashout?: number;
  done: boolean;
};

export type StatefulStep = {
  /** The full server-side state to persist. Never sent to the client as-is. */
  state: Record<string, unknown>;

  /**
   * Extra credits this action commits — doubling down, splitting a pair, taking
   * insurance, letting a coin-flip streak ride.
   *
   * The engine only ASKS. `src/server/play.ts` is what checks the balance and
   * debits it, so a game cannot create chips by returning a negative number and
   * there is still exactly one place that moves them. When the round settles,
   * `multiplier` is relative to the TOTAL staked — base plus every delta — so a
   * doubled hand that wins reports 2.00x rather than 4.00x on half the money.
   */
  stakeDelta?: number;

  /** Set once the round is over; the caller settles the bet. */
  settled?: { multiplier: number; detail: Record<string, unknown> };
};

/** A game that spans several requests, keeping a row in `active_rounds`. */
export type StatefulEngine<Start = unknown, Action = unknown> = {
  key: string;
  stateful: true;
  parseStart(raw: unknown): Start;
  parseAction(raw: unknown): Action;
  /** Deals the round. May settle immediately (a dealt blackjack, for instance). */
  start(input: Start, rng: Rng, ctx: GameContext): StatefulStep;
  act(state: Record<string, unknown>, action: Action, ctx: GameContext): StatefulStep;
  /** Strips anything the player must not see yet. */
  redact(state: Record<string, unknown>): RoundView;
};

/**
 * An engine with its input type erased, for the registry to hold.
 *
 * ============================================================================
 * `any` HERE IS DELIBERATE, AND `unknown`/`never` DO NOT WORK.
 * ============================================================================
 *
 * Each engine's `Input` appears in BOTH a covariant position (the return of
 * `parse`) and a contravariant one (the parameter of `play`). That makes the
 * generic invariant, so `InstantEngine<DiceInput>` is assignable to neither
 * `InstantEngine<unknown>` nor `InstantEngine<never>` — a registry typed with
 * either fails to accept a single engine.
 *
 * What actually guarantees safety is the pairing inside each engine: `parse`
 * either produces the exact shape `play` expects or it throws, and the route
 * turns that throw into a 400. The registry only needs to hold the pair
 * together and hand `parse`'s output straight to `play`, which is what
 * src/server/play.ts does and the only thing it does.
 */
/* eslint-disable-next-line @typescript-eslint/no-explicit-any */
export type Engine = InstantEngine<any> | StatefulEngine<any, any>;

/** Narrowing helper — `engine.stateful` is the discriminant. */
export function isStateful(engine: Engine): engine is StatefulEngine<unknown, unknown> {
  return engine.stateful;
}
