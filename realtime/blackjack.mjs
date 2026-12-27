import { handValue, rankOf } from "../shared/cards.mjs";
import { hashServerSeed, newServerSeed, shuffle } from "../shared/fair.mjs";
import { sql } from "./db.mjs";
import { pushWallet, pushFeed, send } from "./hub.mjs";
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

    this.newShoe();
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
    if (seatIndex < 0 || seatIndex >= this.maxSeats) {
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
      insurance: 0,
      hands: [],
      active: false,
      result: null,
    };

    this.push();
    if (this.phase === "waiting") this.openBetting();
  }

  stand(userId) {
    const seat = this.seated().find((s) => s.userId === userId);
    if (!seat) return;

    // Leaving mid-hand forfeits whatever is staked — the cards are already out
    // and the shoe has moved on.
    this.seats[seat.index] = null;
    this.push();

    if (this.seated().length === 0) {
      clearTimeout(this.timer);
      this.phase = "waiting";
      this.push();
    }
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
      seat.bet = 0;
      seat.insurance = 0;
      seat.hands = [];
      seat.result = null;
    }

    this.push();
    this.timer = setTimeout(() => void this.deal(), BETTING_MS);
  }

  async placeBet(clientId, user, amount) {
    if (this.phase !== "betting") {
      send(clientId, { t: "error", message: "Betting is closed." });
      return;
    }

    const seat = this.seated().find((s) => s.userId === user.id);
    if (!seat) {
      send(clientId, { t: "error", message: "Take a seat first." });
      return;
    }
    if (seat.bet > 0) {
      send(clientId, { t: "error", message: "You already have a bet down." });
      return;
    }

    const stake = Math.floor(Number(amount));
    if (!Number.isInteger(stake) || stake < this.minBet || stake > this.maxBet) {
      send(clientId, { t: "error", message: "Stake is outside the table limits." });
      return;
    }

    try {
      await sql.begin(async (tx) => {
        await debit(tx, user.id, stake, "bet", { note: `live-blackjack ${this.name}` });
      });
    } catch (error) {
      if (error instanceof InsufficientFunds) send(clientId, { t: "error", message: "Not enough chips." });
      else console.error("[bj] bet failed", error);
      return;
    }

    seat.bet = stake;
    seat.staked = stake;
    await pushWallet(user.id);
    this.push();
  }

  async deal() {
    const playing = this.seated().filter((seat) => seat.bet > 0);

    if (playing.length === 0) {
      // Nobody bet. Go round again rather than closing the table — an empty
      // round is not a reason to make everyone re-seat.
      if (this.seated().length === 0) {
        this.phase = "waiting";
        this.push();
        return;
      }
      this.openBetting();
      return;
    }

    this.phase = "playing";
    this.roundNumber += 1;

    for (const seat of playing) {
      seat.hands = [{ cards: [], bet: seat.bet, doubled: false, stood: false, fromSplitAce: false }];
    }

    // Deal in table order, two passes, dealer last — as at a real table.
    for (let pass = 0; pass < 2; pass += 1) {
      for (const seat of playing) seat.hands[0].cards.push(this.draw());
      this.dealer.push(this.draw());
    }

    this.push();
    await pause(DEAL_PAUSE_MS);

    // Insurance, if the dealer shows an ace.
    if (rankOf(this.dealer[0]) === 12) {
      this.phase = "insurance";
      this.deadline = Date.now() + 10_000;
      this.push();
      this.timer = setTimeout(() => void this.afterInsurance(), 10_000);
      return;
    }

    // A ten up means a silent peek.
    if (rankOf(this.dealer[0]) >= 8 && handValue(this.dealer).blackjack) {
      await this.settle();
      return;
    }

    this.beginPlay();
  }

  async takeInsurance(clientId, user, take) {
    if (this.phase !== "insurance") return;
    const seat = this.seated().find((s) => s.userId === user.id);
    if (!seat || seat.bet === 0 || seat.insurance > 0) return;
    if (!take) return;

    const amount = Math.floor(seat.bet / 2);
    try {
      await sql.begin(async (tx) => {
        await debit(tx, user.id, amount, "bet", { note: "live-blackjack insurance" });
      });
      seat.insurance = amount;
      await pushWallet(user.id);
      this.push();
    } catch {
      send(clientId, { t: "error", message: "Not enough chips for insurance." });
    }
  }

  async afterInsurance() {
    clearTimeout(this.timer);
    if (handValue(this.dealer).blackjack) {
      await this.settle();
      return;
    }
    this.beginPlay();
  }

  beginPlay() {
    this.phase = "playing";
    this.actor = this.nextActor(null);
    if (!this.actor) {
      void this.playDealer();
      return;
    }
    this.armClock();
    this.push();
  }

  /** The next hand that needs a decision, scanning seats then hands within them. */
  nextActor(from) {
    const playing = this.seated().filter((seat) => seat.hands.length > 0);

    let startSeat = 0;
    let startHand = 0;
    if (from) {
      startSeat = playing.findIndex((seat) => seat.index === from.seat);
      startHand = from.hand + 1;
      if (startSeat === -1) startSeat = 0;
    }

    for (let s = startSeat; s < playing.length; s += 1) {
      const seat = playing[s];
      const firstHand = s === startSeat ? startHand : 0;

      for (let h = firstHand; h < seat.hands.length; h += 1) {
        const hand = seat.hands[h];
        const value = handValue(hand.cards);
        if (hand.stood || hand.doubled || value.busted) continue;
        if (hand.fromSplitAce && hand.cards.length >= 2) continue;
        if (value.total === 21) continue;
        return { seat: seat.index, hand: h };
      }
    }

    return null;
  }

  armClock() {
    clearTimeout(this.timer);
    this.deadline = Date.now() + ACTION_MS;
    this.timer = setTimeout(() => {
      // Out of time stands. Standing is never worse than being dealt a card the
      // player did not ask for.
      if (this.actor) void this.act(null, { userId: this.seats[this.actor.seat]?.userId }, { action: "stand" });
    }, ACTION_MS);
  }

  async act(clientId, user, message) {
    if (this.phase !== "playing" || !this.actor) return;

    const seat = this.seats[this.actor.seat];
    if (!seat || seat.userId !== user.userId) return;

    const hand = seat.hands[this.actor.hand];
    if (!hand) return;

    switch (message.action) {
      case "hit": {
        hand.cards.push(this.draw());
        const value = handValue(hand.cards);
        if (value.busted || value.total === 21) {
          hand.stood = true;
          this.actor = this.nextActor(this.actor);
        }
        break;
      }

      case "stand":
        hand.stood = true;
        this.actor = this.nextActor(this.actor);
        break;

      case "double": {
        if (hand.cards.length !== 2 || hand.fromSplitAce) return;
        try {
          await sql.begin(async (tx) => {
            await debit(tx, seat.userId, hand.bet, "bet", { note: "live-blackjack double" });
          });
        } catch {
          send(clientId, { t: "error", message: "Not enough chips to double." });
          return;
        }
        seat.staked += hand.bet;
        hand.bet *= 2;
        hand.doubled = true;
        hand.cards.push(this.draw());
        await pushWallet(seat.userId);
        this.actor = this.nextActor(this.actor);
        break;
      }

      case "split": {
        if (hand.cards.length !== 2) return;
        if (rankOf(hand.cards[0]) !== rankOf(hand.cards[1])) return;
        if (seat.hands.length >= 4) return;

        try {
          await sql.begin(async (tx) => {
            await debit(tx, seat.userId, hand.bet, "bet", { note: "live-blackjack split" });
          });
        } catch {
          send(clientId, { t: "error", message: "Not enough chips to split." });
          return;
        }

        const splittingAces = rankOf(hand.cards[0]) === 12;
        const moved = hand.cards.pop();
        seat.staked += hand.bet;

        hand.fromSplitAce = splittingAces;
        hand.cards.push(this.draw());

        seat.hands.splice(this.actor.hand + 1, 0, {
          cards: [moved, this.draw()],
          bet: hand.bet,
          doubled: false,
          stood: false,
          fromSplitAce: splittingAces,
        });

        await pushWallet(seat.userId);

        // Re-resolve the actor: the split may have made THIS hand playable
        // again, or (for aces) finished it.
        this.actor = this.nextActor({ seat: this.actor.seat, hand: this.actor.hand - 1 });
        break;
      }

      default:
        return;
    }

    if (!this.actor) {
      await this.playDealer();
      return;
    }

    this.armClock();
    this.push();
  }

  async playDealer() {
    clearTimeout(this.timer);
    this.phase = "dealer";
    this.push();
    await pause(DEAL_PAUSE_MS);

    const anyLive = this.seated().some((seat) =>
      seat.hands.some((hand) => !handValue(hand.cards).busted),
    );

    if (anyLive) {
      // Stands on all 17s, soft included — the player-friendly rule, and the
      // one the tile advertises.
      while (handValue(this.dealer).total < 17) {
        this.dealer.push(this.draw());
        this.push();
        await pause(700);
      }
    }

    await this.settle();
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
      const staked = seat.staked ?? seat.bet;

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

      const totalStake = staked + seat.insurance;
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
        });

        await pushWallet(seat.userId);

        pushFeed({
          id: `${this.id}:${this.roundNumber}:${seat.index}`,
          game: "live-blackjack",
          username: seat.username,
          avatarHue: seat.avatarHue,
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

    this.timer = setTimeout(() => this.openBetting(), SETTLE_MS);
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
      deadline: this.phase === "waiting" || this.phase === "settled" ? null : this.deadline,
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
              result: seat.result,
              hands: seat.hands.map((hand) => {
                const value = handValue(hand.cards);
                return {
                  cards: hand.cards,
                  total: value.total,
                  soft: value.soft,
                  busted: value.busted,
                  blackjack: value.blackjack,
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

const pause = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

/* -------------------------------------------------------------------------- */
/* Module                                                                      */
/* -------------------------------------------------------------------------- */

export function listTables() {
  return [...tables.values()].map((table) => table.summary());
}

export function getTable(id) {
  return tables.get(id);
}

export async function start() {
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
