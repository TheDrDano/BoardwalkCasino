import { handValue, rankOf } from "../shared/cards.mjs";
import { hashServerSeed, newServerSeed, shuffle } from "../shared/fair.mjs";
import { sql } from "./db.mjs";
import { broadcast, pushWallet, pushFeed, send } from "./hub.mjs";
import { credit, debit, InsufficientFunds, recordBet } from "./wallet.mjs";
import { hasUnlock, UNLOCKS } from "../shared/levels.mjs";

/**
 * Live Blackjack — a shared shoe, a shared dealer, up to five seats.
 *
 * ============================================================================
 * THE SHOE IS THE POINT. IT IS COMMITTED ONCE AND DEALT FROM UNTIL THE CUT CARD.
 * ============================================================================
 *
 * One 6-deck shuffle is committed by hash, then dealt from across many rounds
 * until penetration passes 75%, at which point the shoe is retired, its seed is
 * PUBLISHED, and a new one is committed. That is what makes this different from
 * the solo game, where every hand gets its own shuffle:
 *
 *  - cards genuinely run out, so counting works and the running count the UI
 *    shows is real rather than decorative;
 *  - one seat's cards affect everyone else's, which is the whole social texture
 *    of a blackjack table;
 *  - the reveal at the end of a shoe lets a player verify every hand they
 *    played from it, in one go, against a hash they saw before any of them.
 *
 * Reshuffling between rounds would quietly destroy all three while looking
 * identical on screen.
 *
 * Unlike poker, chips here come straight off the balance — there is no stack.
 * The house is the counterparty, so there is nothing to protect from another
 * tab: an unaffordable bet simply fails.
 */

const BETTING_MS = 15_000;
const ACTION_MS = 20_000;
const SETTLE_MS = 6_000;
const DEAL_PAUSE_MS = 1_200;
const INSURANCE_MS = 10_000;

/** Rounds in a row without a bet before a seat is given up. */
const MAX_IDLE_ROUNDS = 4;

const DECKS = 6;
const SHOE_SIZE = DECKS * 52;
/** Retire the shoe once three quarters of it is gone. */
const PENETRATION = 0.75;

const tables = new Map();

const registry = { subscribersOf: () => [], getClient: () => null };

export function wire({ subscribersOf, getClient }) {
  registry.subscribersOf = subscribersOf;
  registry.getClient = getClient;
}

/* -------------------------------------------------------------------------- */
/* Table                                                                       */
/* -------------------------------------------------------------------------- */

class Table {
  constructor(config) {
    this.id = config.id;
    this.name = config.name;
    this.minBet = Number(config.min_bet);
    this.maxBet = Number(config.max_bet);
    this.maxSeats = config.max_seats;

    this.channel = `bj:${this.id}`;

    this.seats = new Array(this.maxSeats).fill(null);
    this.phase = "waiting"; // waiting | betting | playing | dealer | settled
    this.dealer = [];
    this.actor = null; // { seat, hand }
    this.deadline = 0;
    this.roundNumber = 0;
    this.lastResult = null;

    this.shoe = null;
    this.timer = null;

    /** The tail of the work queue. See `exclusive`. */
    this.queue = Promise.resolve();

    this.newShoe();
  }

  /**
   * Runs one thing at a time on this table.
   *
   * Taking chips means waiting for Postgres, and a second message can arrive during that wait.
   * Two quick clicks on Double both used to pass the "two cards" check and doubled twice, and
   * two on Bet took the stake twice while the table counted one.
   */
  exclusive(work) {
    const run = this.queue.then(work);
    this.queue = run.catch((error) => console.error("[bj]", this.name, error));
    return this.queue;
  }

  after(ms, work) {
    clearTimeout(this.timer);
    this.timer = setTimeout(() => void this.exclusive(work), ms);
  }

  /* ------------------------------------------------------------------- shoe */

  newShoe() {
    const previousSeed = this.shoe?.serverSeed ?? null;

    const serverSeed = newServerSeed();
    // Chained, like Crash: the retiring shoe's revealed seed becomes the next
    // one's client seed, so the house cannot pick a favourable shuffle after
    // seeing who is at the table.
    const clientSeed = previousSeed ?? `${this.id}:genesis`;

    this.shoe = {
      serverSeed,
      serverSeedHash: hashServerSeed(serverSeed),
      clientSeed,
      nonce: (this.shoe?.nonce ?? 0) + 1,
      cards: shuffle(SHOE_SIZE, serverSeed, clientSeed, (this.shoe?.nonce ?? 0) + 1).map(
        (index) => index % 52,
      ),
      at: 0,
      // Published only when the shoe is retired.
      retiredSeed: previousSeed,
    };
  }

  draw() {
    return this.shoe.cards[this.shoe.at++];
  }

  penetration() {
    return this.shoe.at / SHOE_SIZE;
  }

  /**
   * The Hi-Lo running count over what has been dealt.
   *
   * Shown to everyone, deliberately. Hiding it would not stop a determined
   * player counting — it would only mean the casual players are the ones
   * without the information, which is the wrong way round for a game whose
   * whole pitch is that nothing is concealed.
   */
  runningCount() {
    let count = 0;
    for (let i = 0; i < this.shoe.at; i += 1) {
      const rank = rankOf(this.shoe.cards[i]);
      if (rank <= 4) count += 1; // 2-6
      else if (rank >= 8) count -= 1; // 10, J, Q, K, A
    }
    return count;
  }

  /* ---------------------------------------------------------------- seating */

  seated() {
    return this.seats.filter(Boolean);
  }

  sit(clientId, user, seatIndex) {
    if (!Number.isInteger(seatIndex) || seatIndex < 0 || seatIndex >= this.maxSeats) {
      send(clientId, { t: "error", message: "No such seat." });
      return;
    }
    if (this.seats[seatIndex]) {
      send(clientId, { t: "error", message: "That seat is taken." });
      return;
    }
    if (this.seated().some((seat) => seat.userId === user.id)) {
      send(clientId, { t: "error", message: "You are already at this table." });
      return;
    }
    if (user.tableBanned) {
      send(clientId, {
        t: "error",
        message: user.tableBanReason ?? "You are barred from the live tables.",
      });
      return;
    }
    if (!hasUnlock(user.totalWagered, "liveTables", user.levelOverride)) {
      send(clientId, {
        t: "error",
        message: `Live tables unlock at level ${UNLOCKS.liveTables}.`,
      });
      return;
    }

    this.seats[seatIndex] = {
      index: seatIndex,
      userId: user.id,
      username: user.displayName,
      avatarHue: user.avatarHue,
      avatarKey: user.avatarKey,
      bet: 0,
      staked: 0,
      betRow: null,
      insurance: 0,
      insuranceAnswered: false,
      idleRounds: 0,
      leaving: false,
      hands: [],
      result: null,
    };

    this.push();
    this.announce();
    if (this.phase === "waiting") this.openBetting();
  }

  /** Whether this player still has chips riding on the round. */
  inRound(seat) {
    return seat.bet > 0 && this.phase !== "settled";
  }

  vacate(seat) {
    this.seats[seat.index] = null;
    this.push();
    this.announce();
    if (this.seated().length === 0 && this.phase !== "settled") {
      clearTimeout(this.timer);
      this.phase = "waiting";
      this.push();
    }
  }

  /** Keeps the seat counts in the table list right. */
  announce() {
    broadcast("lobby", { t: "bj:tables", tables: listTables() });
  }

  /**
   * Gives up a seat.
   *
   * With chips on the table the hands stand as they are, exactly like running out of time, and
   * whatever they win is paid. Emptying the seat in the middle of a hand left the table waiting
   * for a player who was no longer there, and it never moved again.
   */
  leave(userId) {
    return this.exclusive(async () => {
      const seat = this.seated().find((s) => s.userId === userId);
      if (!seat) return;

      if (!this.inRound(seat)) {
        this.vacate(seat);
        return;
      }

      // Nothing has been dealt yet, so the bet comes back.
      if (this.phase === "betting") {
        await sql.begin(async (tx) => {
          await credit(tx, userId, seat.staked, "adjustment", { note: "live-blackjack bet returned" });
          await tx`update blackjack_bets set settled = true where id = ${seat.betRow}`;
        });
        await pushWallet(userId);
        this.vacate(seat);
        return;
      }

      seat.leaving = true;
      seat.insuranceAnswered = true;
      for (const hand of seat.hands) hand.stood = true;

      if (this.phase === "insurance") await this.insuranceMaybeDone();
      else if (this.actor?.seat === seat.index) await this.next();
      else this.push();
    });
  }

  /* -------------------------------------------------------------- lifecycle */

  openBetting() {
    clearTimeout(this.timer);

    // A retired shoe is replaced BETWEEN rounds, never mid-hand.
    if (this.penetration() >= PENETRATION) {
      const retired = this.shoe;
      this.newShoe();
      for (const clientId of registry.subscribersOf(this.channel)) {
        send(clientId, {
          t: "bj:shoe",
          retired: {
            serverSeed: retired.serverSeed,
            serverSeedHash: retired.serverSeedHash,
            clientSeed: retired.clientSeed,
            nonce: retired.nonce,
          },
          fresh: { serverSeedHash: this.shoe.serverSeedHash, nonce: this.shoe.nonce },
        });
      }
    }

    this.phase = "betting";
    this.deadline = Date.now() + BETTING_MS;
    this.dealer = [];
    this.actor = null;
    this.lastResult = null;

    for (const seat of this.seated()) {
      if (seat.leaving || seat.idleRounds >= MAX_IDLE_ROUNDS) {
        this.seats[seat.index] = null;
        this.announce();
        continue;
      }
      seat.bet = 0;
      seat.staked = 0;
      seat.betRow = null;
      seat.insurance = 0;
      seat.insuranceAnswered = false;
      seat.hands = [];
      seat.result = null;
    }

    if (this.seated().length === 0) {
      this.phase = "waiting";
      this.push();
      return;
    }

    this.push();
    this.after(BETTING_MS, () => this.deal());
  }

  /**
   * Takes chips for this round and records them, in one transaction.
   * @returns whether the player could cover it
   */
  async stake(clientId, seat, amount, note) {
    try {
      await sql.begin(async (tx) => {
        await debit(tx, seat.userId, amount, "bet", { note });
        if (seat.betRow) {
          await tx`update blackjack_bets set stake = stake + ${amount} where id = ${seat.betRow}`;
        } else {
          const [row] = await tx`
            insert into blackjack_bets (table_id, user_id, stake)
            values (${this.id}, ${seat.userId}, ${amount}) returning id
          `;
          seat.betRow = row.id;
        }
      });
    } catch (error) {
      if (!(error instanceof InsufficientFunds)) console.error("[bj] stake failed", error);
      send(clientId, {
        t: "error",
        message:
          error instanceof InsufficientFunds
            ? "You don't have enough tokens for that."
            : "That didn't go through. Try again.",
      });
      return false;
    }
    seat.staked += amount;
    await pushWallet(seat.userId);
    return true;
  }

  placeBet(clientId, user, amount) {
    return this.exclusive(async () => {
      if (this.phase !== "betting") {
        send(clientId, { t: "error", message: "Betting is closed." });
        return;
      }

      const seat = this.seated().find((s) => s.userId === user.id);
      if (!seat) {
        send(clientId, { t: "error", message: "Take a seat first." });
        return;
      }
      if (seat.bet > 0) return;

      const stake = Number(amount);
      if (!Number.isSafeInteger(stake) || stake < this.minBet || stake > this.maxBet) {
        send(clientId, {
          t: "error",
          message: `This table takes ${this.minBet.toLocaleString("en-US")} to ${this.maxBet.toLocaleString("en-US")} tokens.`,
        });
        return;
      }

      if (!(await this.stake(clientId, seat, stake, `live-blackjack ${this.name}`))) return;
      seat.bet = stake;
      seat.idleRounds = 0;
      this.push();

      // Everybody is in, so there's nothing left to wait for.
      if (this.seated().every((s) => s.bet > 0)) await this.deal();
    });
  }

  async deal() {
    if (this.phase !== "betting") return;
    clearTimeout(this.timer);

    const playing = this.seated().filter((seat) => seat.bet > 0);
    for (const seat of this.seated()) if (seat.bet === 0) seat.idleRounds += 1;

    if (playing.length === 0) {
      // Nobody bet. Go round again rather than closing the table: an empty
      // round is not a reason to make everyone re-seat.
      this.openBetting();
      return;
    }

    this.phase = "dealing";
    this.roundNumber += 1;

    for (const seat of playing) {
      seat.hands = [{ cards: [], bet: seat.bet, doubled: false, stood: false, fromSplitAce: false }];
    }

    // Deal in table order, two passes, dealer last, as at a real table.
    for (let pass = 0; pass < 2; pass += 1) {
      for (const seat of playing) seat.hands[0].cards.push(this.draw());
      this.dealer.push(this.draw());
    }

    this.push();
    this.after(DEAL_PAUSE_MS, async () => {
      // Insurance, if the dealer shows an ace.
      if (rankOf(this.dealer[0]) === 12) {
        this.phase = "insurance";
        this.deadline = Date.now() + INSURANCE_MS;
        this.push();
        this.after(INSURANCE_MS, () => this.afterInsurance());
        // Someone can have left during the deal.
        await this.insuranceMaybeDone();
        return;
      }

      // A ten up means a silent peek.
      if (rankOf(this.dealer[0]) >= 8 && handValue(this.dealer).blackjack) {
        await this.settle();
        return;
      }

      await this.beginPlay();
    });
  }

  takeInsurance(clientId, user, take) {
    return this.exclusive(async () => {
      if (this.phase !== "insurance") return;
      const seat = this.seated().find((s) => s.userId === user.id);
      if (!seat || seat.bet === 0 || seat.insuranceAnswered) return;

      if (take) {
        const amount = Math.floor(seat.bet / 2);
        if (!(await this.stake(clientId, seat, amount, "live-blackjack insurance"))) return;
        seat.insurance = amount;
      }
      seat.insuranceAnswered = true;
      await this.insuranceMaybeDone();
    });
  }

  /** Moves on as soon as everyone has answered, instead of always waiting out the clock. */
  async insuranceMaybeDone() {
    if (this.phase !== "insurance") return;
    const waiting = this.seated().some((seat) => seat.bet > 0 && !seat.insuranceAnswered);
    if (waiting) this.push();
    else await this.afterInsurance();
  }

  async afterInsurance() {
    if (this.phase !== "insurance") return;
    clearTimeout(this.timer);
    if (handValue(this.dealer).blackjack) {
      await this.settle();
      return;
    }
    await this.beginPlay();
  }

  async beginPlay() {
    this.phase = "playing";
    this.actor = null;
    await this.next();
  }

  /** Hands the turn to the next hand that needs a decision, or to the dealer. */
  async next() {
    this.actor = this.nextActor();
    if (!this.actor) {
      await this.playDealer();
      return;
    }
    this.armClock();
    this.push();
  }

  /**
   * The next hand that needs a decision, in table order.
   *
   * Always looks from the first seat. Finished hands are skipped anyway, and a position
   * remembered from before goes wrong when that seat empties or a hand is split.
   */
  nextActor() {
    for (const seat of this.seated()) {
      for (const [index, hand] of seat.hands.entries()) {
        const value = handValue(hand.cards);
        if (hand.stood || hand.doubled || value.busted) continue;
        if (hand.fromSplitAce && hand.cards.length >= 2) continue;
        if (value.total === 21) continue;
        return { seat: seat.index, hand: index };
      }
    }
    return null;
  }

  armClock() {
    this.deadline = Date.now() + ACTION_MS;
    this.after(ACTION_MS, async () => {
      // Out of time stands. Standing is never worse than being dealt a card the
      // player did not ask for.
      const hand = this.actor && this.seats[this.actor.seat]?.hands[this.actor.hand];
      if (hand) hand.stood = true;
      await this.next();
    });
  }

  act(clientId, user, message) {
    return this.exclusive(async () => {
      if (this.phase !== "playing" || !this.actor) return;

      const seat = this.seats[this.actor.seat];
      if (!seat || seat.userId !== user.id) return;

      const hand = seat.hands[this.actor.hand];

      switch (message.action) {
        case "hit":
          hand.cards.push(this.draw());
          break;

        case "stand":
          hand.stood = true;
          break;

        case "double":
          if (hand.cards.length !== 2 || hand.fromSplitAce) return;
          if (!(await this.stake(clientId, seat, hand.bet, "live-blackjack double"))) return;
          hand.bet *= 2;
          hand.doubled = true;
          hand.cards.push(this.draw());
          break;

        case "split": {
          if (hand.cards.length !== 2 || seat.hands.length >= 4) return;
          if (rankOf(hand.cards[0]) !== rankOf(hand.cards[1])) return;
          if (!(await this.stake(clientId, seat, hand.bet, "live-blackjack split"))) return;

          const aces = rankOf(hand.cards[0]) === 12;
          const moved = hand.cards.pop();
          hand.fromSplitAce = aces;
          hand.cards.push(this.draw());

          seat.hands.splice(this.actor.hand + 1, 0, {
            cards: [moved, this.draw()],
            bet: hand.bet,
            doubled: false,
            stood: false,
            fromSplitAce: aces,
          });
          break;
        }

        default:
          return;
      }

      await this.next();
    });
  }

  async playDealer() {
    clearTimeout(this.timer);
    this.actor = null;
    this.phase = "dealer";
    this.push();

    // A busted hand has lost and a natural has already won. Only the rest care what the dealer
    // ends up with.
    const waiting = this.seated().some((seat) =>
      seat.hands.some((hand) => {
        const value = handValue(hand.cards);
        return !value.busted && !(value.blackjack && seat.hands.length === 1);
      }),
    );

    // One card per timer, so leaving or sitting down isn't held up while the dealer draws.
    const step = async () => {
      // Stands on all 17s, soft included: the player-friendly rule, and the
      // one the tile advertises.
      if (waiting && handValue(this.dealer).total < 17) {
        this.dealer.push(this.draw());
        this.push();
        this.after(700, step);
        return;
      }
      await this.settle();
    };
    this.after(DEAL_PAUSE_MS, step);
  }

  async settle() {
    clearTimeout(this.timer);
    this.phase = "settled";

    const dealerValue = handValue(this.dealer);
    const dealerBlackjack = dealerValue.blackjack;

    const results = [];

    for (const seat of this.seated()) {
      if (!seat.bet) continue;

      let ret = 0;

      if (seat.insurance > 0 && dealerBlackjack) ret += seat.insurance * 3;

      const handResults = seat.hands.map((hand) => {
        const value = handValue(hand.cards);
        const natural = value.blackjack && seat.hands.length === 1;

        if (value.busted) return { cards: hand.cards, total: value.total, outcome: "bust", returned: 0 };

        if (natural && !dealerBlackjack) {
          const back = Math.floor(hand.bet * 2.5);
          ret += back;
          return { cards: hand.cards, total: 21, outcome: "blackjack", returned: back };
        }
        if (dealerBlackjack) {
          if (natural) {
            ret += hand.bet;
            return { cards: hand.cards, total: value.total, outcome: "push", returned: hand.bet };
          }
          return { cards: hand.cards, total: value.total, outcome: "lose", returned: 0 };
        }
        if (dealerValue.busted || value.total > dealerValue.total) {
          ret += hand.bet * 2;
          return { cards: hand.cards, total: value.total, outcome: "win", returned: hand.bet * 2 };
        }
        if (value.total === dealerValue.total) {
          ret += hand.bet;
          return { cards: hand.cards, total: value.total, outcome: "push", returned: hand.bet };
        }
        return { cards: hand.cards, total: value.total, outcome: "lose", returned: 0 };
      });

      // Insurance, doubles and splits are in here already: it's what left the balance.
      const totalStake = seat.staked;
      const multiplier = totalStake > 0 ? ret / totalStake : 0;

      try {
        await sql.begin(async (tx) => {
          const betId = await recordBet(tx, {
            userId: seat.userId,
            game: "live-blackjack",
            stake: totalStake,
            multiplier,
            payout: ret,
            detail: {
              table: this.name,
              dealer: this.dealer,
              dealerTotal: dealerValue.total,
              hands: handResults,
              insurance: seat.insurance,
            },
          });
          if (ret > 0) {
            await credit(tx, seat.userId, ret, "payout", { betId, note: "live-blackjack" });
          }
          await tx`update blackjack_bets set settled = true where id = ${seat.betRow}`;
        });

        await pushWallet(seat.userId);

        pushFeed({
          id: `${this.id}:${this.roundNumber}:${seat.index}`,
          game: "live-blackjack",
          username: seat.username,
          avatarHue: seat.avatarHue,
          avatarKey: seat.avatarKey,
          stake: totalStake,
          multiplier,
          payout: ret,
          profit: ret - totalStake,
          at: new Date().toISOString(),
        });
      } catch (error) {
        console.error("[bj] settlement failed", error);
      }

      seat.result = { hands: handResults, returned: ret, staked: totalStake };
      results.push({ seat: seat.index, username: seat.username, ...seat.result });
    }

    this.lastResult = { dealer: this.dealer, dealerTotal: dealerValue.total, results };
    this.push();

    this.after(SETTLE_MS, () => this.openBetting());
  }

  /* ------------------------------------------------------------------- view */

  view() {
    // Nothing here is per-player: at blackjack every card on the table is face
    // up except the dealer's hole card, which is hidden from EVERYONE equally.
    // That is why this table can broadcast and Hold'em cannot.
    return {
      t: "bj:state",
      tableId: this.id,
      name: this.name,
      minBet: this.minBet,
      maxBet: this.maxBet,
      phase: this.phase,
      // Time left rather than a clock time: the player's clock can be minutes off.
      endsIn: ["betting", "insurance", "playing"].includes(this.phase)
        ? Math.max(0, this.deadline - Date.now())
        : null,
      dealer:
        this.phase === "dealer" || this.phase === "settled" ? this.dealer : this.dealer.slice(0, 1),
      dealerTotal:
        this.phase === "dealer" || this.phase === "settled"
          ? handValue(this.dealer).total
          : this.dealer.length
            ? handValue(this.dealer.slice(0, 1)).total
            : 0,
      holeHidden: !(this.phase === "dealer" || this.phase === "settled"),
      actor: this.actor,
      roundNumber: this.roundNumber,
      shoe: {
        serverSeedHash: this.shoe.serverSeedHash,
        nonce: this.shoe.nonce,
        dealt: this.shoe.at,
        size: SHOE_SIZE,
        penetration: Math.round(this.penetration() * 100),
        count: this.runningCount(),
      },
      lastResult: this.lastResult,
      seats: this.seats.map((seat) =>
        seat
          ? {
              index: seat.index,
              userId: seat.userId,
              username: seat.username,
              avatarHue: seat.avatarHue,
              avatarKey: seat.avatarKey,
              bet: seat.bet,
              insurance: seat.insurance,
              insuranceAnswered: seat.insuranceAnswered,
              leaving: seat.leaving,
              result: seat.result,
              hands: seat.hands.map((hand) => {
                const value = handValue(hand.cards);
                return {
                  cards: hand.cards,
                  total: value.total,
                  soft: value.soft,
                  busted: value.busted,
                  // Two cards making 21 after a split is a 21, not a blackjack.
                  blackjack: value.blackjack && seat.hands.length === 1,
                  bet: hand.bet,
                  doubled: hand.doubled,
                  stood: hand.stood,
                };
              }),
            }
          : null,
      ),
    };
  }

  push() {
    for (const clientId of registry.subscribersOf(this.channel)) {
      send(clientId, this.view());
    }
  }

  summary() {
    return {
      id: this.id,
      name: this.name,
      minBet: this.minBet,
      maxBet: this.maxBet,
      maxSeats: this.maxSeats,
      seated: this.seated().length,
      phase: this.phase,
    };
  }
}

/* -------------------------------------------------------------------------- */
/* Module                                                                      */
/* -------------------------------------------------------------------------- */

export function listTables() {
  return [...tables.values()].map((table) => table.summary());
}

export function getTable(id) {
  return tables.get(id);
}

/** Gives up this player's seats, for someone who has been disconnected too long. */
export function leaveAll(userId) {
  for (const table of tables.values()) void table.leave(userId);
}

export async function start() {
  // Hands that were in progress died with the old process, so their bets go back.
  const open = await sql`select id, user_id, stake from blackjack_bets where not settled`;
  for (const bet of open) {
    await sql.begin(async (tx) => {
      await credit(tx, bet.user_id, Number(bet.stake), "adjustment", {
        note: "blackjack hand abandoned on restart",
      });
      await tx`update blackjack_bets set settled = true where id = ${bet.id}`;
    });
  }
  if (open.length > 0) console.log(`[bj] refunded ${open.length} unfinished hands`);

  const rows = await sql`select * from blackjack_tables where enabled order by sort_order`;
  for (const row of rows) tables.set(row.id, new Table(row));
  console.log(`[bj] ${tables.size} tables running`);
}

export function stop() {
  for (const table of tables.values()) clearTimeout(table.timer);
}

export function stats() {
  return {
    tables: tables.size,
    seated: [...tables.values()].reduce((sum, table) => sum + table.seated().length, 0),
  };
}
