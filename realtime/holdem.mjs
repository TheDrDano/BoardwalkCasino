import { evaluate } from "../shared/cards.mjs";
import { hashServerSeed, newServerSeed, shuffle } from "../shared/fair.mjs";
import { persist, sql } from "./db.mjs";
import { broadcast, pushWallet, send, sendToUser } from "./hub.mjs";
import { credit, debit, InsufficientFunds } from "./wallet.mjs";
import { IDLE_REAP_MS, MAX_TABLES_PER_PLAYER, TABLE_LIMITS, validateTable } from "../shared/poker.mjs";
import { hasUnlock, UNLOCKS } from "../shared/levels.mjs";

/**
 * Texas Hold'em — real multi-seat tables.
 *
 * ============================================================================
 * THE HOUSE IS NOT A PLAYER HERE. IT TAKES RAKE AND NOTHING ELSE.
 * ============================================================================
 *
 * Every other game in this product is player-versus-house with a designed edge.
 * Poker is players against each other, and the house's entire income is a
 * capped percentage of pots that saw a flop. That changes what "fair" has to
 * mean: it is no longer enough that the deck is honest — no player may ever
 * learn anything about another player's cards, at any point, through any
 * message this service sends.
 *
 * That is enforced in one place, `viewFor()`, which builds a DIFFERENT payload
 * per recipient. Hole cards are attached only to their owner's copy, and only
 * revealed to the table at a showdown that actually happens. There is no
 * "broadcast the table state" path in this file at all, deliberately: a single
 * `broadcast(channel, state)` call with everyone's cards in it is the one bug
 * that would quietly ruin the game, and the way to prevent it is to make the
 * function that would do it not exist.
 *
 * ============================================================================
 * STACKS ARE NOT BALANCES
 * ============================================================================
 *
 * Sitting down moves chips from `users.balance` into `poker_seats.stack` (a
 * `buyin` ledger row); standing up moves them back (`cashout`). If the table
 * stack were just the balance, a player could spend chips from another tab that
 * they had already committed to a hand here.
 */

const ACTION_MS = 20_000;
const HAND_PAUSE_MS = 4_000;
const SHOWDOWN_MS = 6_000;
/** Between cards when everyone is all in and the rest of the board is dealt out. */
const RUNOUT_MS = 1_100;

/** Turns missed in a row before a player is stood up. */
const MAX_MISSED_TURNS = 2;

/** tableId -> Table */
const tables = new Map();

/* -------------------------------------------------------------------------- */
/* Pot construction                                                            */
/* -------------------------------------------------------------------------- */

/**
 * Splits the committed chips into a main pot and any side pots.
 *
 * A side pot exists whenever someone is all-in for less than another player has
 * bet: they can only win the portion everyone matched. Getting this wrong is
 * the single most common poker bug, and it is invisible until the one hand a
 * short stack wins — at which point they are paid chips they were never
 * eligible for, out of a pot that then cannot pay the player who actually won
 * the rest.
 */
export function buildPots(contributions) {
  const contributors = contributions.filter((entry) => entry.committed > 0);
  const levels = [...new Set(contributors.map((entry) => entry.committed))].sort((a, b) => a - b);

  const pots = [];
  let previous = 0;

  for (const level of levels) {
    let amount = 0;
    const eligible = [];

    for (const entry of contributors) {
      amount += Math.max(0, Math.min(entry.committed, level) - previous);
      // A folded player's chips stay in the pot but they cannot win it.
      if (entry.committed >= level && !entry.folded) eligible.push(entry.index);
    }

    // Nobody left can win this layer: the players who put it in all folded. It belongs to
    // whoever wins the layer below, not to nobody.
    if (eligible.length === 0 && pots.length > 0) pots[pots.length - 1].amount += amount;
    else pots.push({ amount, eligible });
    previous = level;
  }

  return pots;
}

/* -------------------------------------------------------------------------- */
/* Table                                                                       */
/* -------------------------------------------------------------------------- */

class Table {
  constructor(config) {
    this.id = config.id;
    this.name = config.name;
    this.smallBlind = Number(config.small_blind);
    this.bigBlind = Number(config.big_blind);
    this.maxSeats = config.max_seats;
    this.minBuyIn = Number(config.min_buy_in);
    this.maxBuyIn = Number(config.max_buy_in);
    this.rakeBp = config.rake_bp;
    this.rakeCap = Number(config.rake_cap);
    this.createdBy = config.created_by ?? null;
    this.ephemeral = Boolean(config.ephemeral);
    this.lastActiveAt = config.last_active_at ? new Date(config.last_active_at).getTime() : Date.now();

    this.channel = `holdem:${this.id}`;

    /** Fixed-length array; index is the seat number. */
    this.seats = new Array(this.maxSeats).fill(null);

    this.phase = "waiting"; // waiting | preflop | flop | turn | river | showdown
    this.button = 0;
    this.board = [];
    this.deck = [];
    this.deckAt = 0;
    this.currentBet = 0;
    this.minRaise = this.bigBlind;
    this.actor = null;
    this.actionDeadline = 0;
    this.handNumber = 0;
    this.hand = null; // { serverSeed, hash, clientSeed, nonce }
    /** Chips left in the pot by players who stood up in the middle of the hand. */
    this.dead = [];
    this.lastResult = null;

    this.timer = null;
  }

  /** A hand is being played, from the first card to the last. The showdown is over it. */
  handRunning() {
    return !["waiting", "showdown"].includes(this.phase);
  }

  /* ---------------------------------------------------------------- seating */

  seated() {
    return this.seats.filter(Boolean);
  }

  /** Players with chips who are not sitting out — the ones a hand can be dealt to. */
  ready() {
    return this.seated().filter((seat) => !seat.sittingOut && seat.stack > 0);
  }

  /** Still contesting the pot: not folded, and either has chips or is all-in. */
  live() {
    return this.seated().filter((seat) => seat.inHand && !seat.folded);
  }

  /** Live players who can still put chips in. */
  actionable() {
    return this.live().filter((seat) => !seat.allIn);
  }

  async sit(clientId, user, seatIndex, buyIn) {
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

    // A SEATED table is the one place an unproven account costs other people
    // time: an empty chair holds up a hand, and someone who leaves mid-hand
    // makes everyone wait out the clock.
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
        message: `Poker tables unlock at level ${UNLOCKS.liveTables}. Play a few solo games first.`,
      });
      return;
    }

    const amount = Number(buyIn);
    if (!Number.isSafeInteger(amount) || amount < this.minBuyIn || amount > this.maxBuyIn) {
      send(clientId, {
        t: "error",
        message: `Bring between ${this.minBuyIn.toLocaleString("en-US")} and ${this.maxBuyIn.toLocaleString("en-US")} tokens.`,
      });
      return;
    }

    let rowId;
    try {
      await sql.begin(async (tx) => {
        await debit(tx, user.id, amount, "buyin", { note: `holdem ${this.name}` });
        const [row] = await tx`
          insert into poker_seats (table_id, user_id, seat_index, stack)
          values (${this.id}, ${user.id}, ${seatIndex}, ${amount})
          returning id
        `;
        rowId = row.id;
      });
    } catch (error) {
      if (error instanceof InsufficientFunds) {
        send(clientId, {
          t: "error",
          message: `Not enough chips for a ${amount.toLocaleString("en-US")} buy-in.`,
        });
      } else if (error.code === "23505") {
        // Somebody was a moment faster, or the last player is still being paid out.
        send(clientId, { t: "error", message: "That seat isn't free yet. Try again." });
      } else {
        console.error("[holdem] sit failed", error);
        send(clientId, { t: "error", message: "Could not take that seat." });
      }
      return;
    }

    this.seats[seatIndex] = {
      index: seatIndex,
      rowId,
      userId: user.id,
      username: user.displayName,
      avatarHue: user.avatarHue,
      avatarKey: user.avatarKey,
      stack: amount,
      cards: [],
      bet: 0,
      committed: 0,
      folded: false,
      allIn: false,
      acted: false,
      inHand: false,
      sittingOut: false,
      leaving: false,
      missedTurns: 0,
      lastAction: null,
    };

    await pushWallet(user.id);
    this.touch();
    this.push();
    this.announce();
    this.maybeStart();
  }

  /**
   * Marks the table as in use.
   *
   * Written to Postgres rather than kept in memory because the reaper has to
   * survive a restart: after a deploy every in-memory timestamp would be "just
   * now", and no abandoned table would ever be cleaned up.
   */
  touch() {
    this.lastActiveAt = Date.now();
    sql`update poker_tables set last_active_at = now() where id = ${this.id}`.catch(() => {});
  }

  /**
   * Gives up a seat and moves the stack back to the balance.
   *
   * Standing up in the middle of a hand folds it. What's already in the pot stays there:
   * returning it would let anyone escape a losing hand by leaving. Once the betting is over for
   * a player there's no decision left to dodge, so they keep their share of the pot and leave
   * when the hand is over.
   */
  async stand(userId) {
    const seat = this.seated().find((s) => s.userId === userId);
    if (!seat) return;

    if (this.handRunning() && seat.inHand) {
      if (!seat.folded && (seat.allIn || this.phase === "runout")) {
        seat.leaving = true;
        this.push();
        return;
      }

      // Emptying the seat used to take these chips out of the hand, and they were gone.
      if (seat.committed > 0) this.dead.push({ index: -1, committed: seat.committed, folded: true });
      seat.folded = true;
      seat.committed = 0;
    }

    const remaining = seat.stack;
    const wasActor = this.actor === seat.index;
    this.seats[seat.index] = null;

    // Only while a hand is running. During the showdown the pot has been paid already, and
    // moving the hand along again paid it a second time.
    if (this.handRunning() && this.phase !== "runout") {
      if (this.live().length <= 1) void this.finish(false);
      else if (wasActor) this.advance(seat.index);
    }

    try {
      // The balance first and then the seat, the same order as sitting down. The other way
      // round, leaving and sitting straight back down could deadlock, and the stack was lost.
      await persist(async (tx) => {
        await credit(tx, userId, remaining, "cashout", { note: `holdem ${this.name}` });
        await tx`delete from poker_seats where id = ${seat.rowId}`;
      });
      await pushWallet(userId);
    } catch (error) {
      console.error("[holdem] stand failed", error);
    }

    this.push();
    this.announce();
  }

  /** Keeps the seat counts in the table list right. */
  announce() {
    broadcast("lobby", { t: "holdem:tables", tables: listTables() });
  }

  /* ------------------------------------------------------------------ hands */

  maybeStart() {
    if (this.phase !== "waiting") return;
    if (this.ready().length < 2) return;
    clearTimeout(this.timer);
    this.timer = setTimeout(() => void this.startHand(), HAND_PAUSE_MS);
  }

  async startHand() {
    if (this.handRunning()) return;
    if (this.ready().length < 2) {
      this.phase = "waiting";
      this.push();
      return;
    }

    this.handNumber += 1;

    // A fresh seed per hand, committed by its hash before a card is dealt. The
    // hash goes out with the hand's opening state; the seed is published at the
    // end of the hand, so any player can re-derive the shuffle and confirm the
    // board and every shown hole card came from it.
    const serverSeed = newServerSeed();
    const clientSeed = `${this.id}:${this.handNumber}`;
    this.hand = {
      serverSeed,
      serverSeedHash: hashServerSeed(serverSeed),
      clientSeed,
      nonce: this.handNumber,
    };

    this.deck = shuffle(52, serverSeed, clientSeed, this.handNumber);
    this.deckAt = 0;
    this.board = [];
    this.dead = [];
    this.lastResult = null;
    this.currentBet = 0;
    this.minRaise = this.bigBlind;

    // Reset every seat, then deal to those in.
    for (const seat of this.seated()) {
      seat.cards = [];
      seat.bet = 0;
      seat.committed = 0;
      seat.folded = false;
      seat.allIn = false;
      seat.acted = false;
      seat.lastAction = null;
      seat.handScore = null;
      seat.inHand = !seat.sittingOut && seat.stack > 0;
    }

    // Move the button to the next occupied seat.
    this.button = this.nextOccupied(this.button);

    const players = this.seated().filter((seat) => seat.inHand);

    // Heads-up reverses the blinds: the BUTTON posts the small blind and acts
    // first preflop, then acts LAST on every later street. Using the ring-game
    // order at two players is a real rules bug that changes who has position.
    const headsUp = players.length === 2;
    const sbIndex = headsUp ? this.button : this.nextInHand(this.button);
    const bbIndex = headsUp ? this.nextInHand(this.button) : this.nextInHand(sbIndex);

    this.postBlind(this.seats[sbIndex], this.smallBlind);
    this.postBlind(this.seats[bbIndex], this.bigBlind);

    this.currentBet = this.bigBlind;
    this.minRaise = this.bigBlind;

    for (const seat of players) {
      seat.cards = [this.draw(), this.draw()];
    }

    this.phase = "preflop";
    // The big blind has already put in a full bet but has NOT acted — they get
    // the option to raise when action returns. `acted` stays false for exactly
    // that reason.
    this.advance(bbIndex);
  }

  postBlind(seat, amount) {
    const posted = Math.min(amount, seat.stack);
    seat.stack -= posted;
    seat.bet = posted;
    seat.committed = posted;
    if (seat.stack === 0) seat.allIn = true;
  }

  draw() {
    return this.deck[this.deckAt++];
  }

  nextOccupied(from) {
    for (let step = 1; step <= this.maxSeats; step += 1) {
      const index = (from + step) % this.maxSeats;
      if (this.seats[index]) return index;
    }
    return from;
  }

  /** The next seat round the table that was dealt in and hasn't folded. */
  nextInHand(from) {
    return this.nextWhere(from, (seat) => seat.inHand && !seat.folded);
  }

  nextWhere(from, test) {
    for (let step = 1; step <= this.maxSeats; step += 1) {
      const index = (from + step) % this.maxSeats;
      if (this.seats[index] && test(this.seats[index])) return index;
    }
    return from;
  }

  setActor(index) {
    this.actor = index;
    this.actionDeadline = Date.now() + ACTION_MS;

    clearTimeout(this.timer);
    this.timer = setTimeout(() => {
      // The clock ran out. Checking is free, so take it; otherwise fold. This is
      // what a real table does, and it is why a disconnect costs the blind
      // rather than the stack.
      const seat = this.seats[this.actor];
      if (!seat) return;
      const missed = seat.missedTurns + 1;
      this.act(seat.userId, { action: seat.bet === this.currentBet ? "check" : "fold" });
      seat.missedTurns = missed;
      // They have walked away. Without this an empty chair holds up every hand and keeps
      // paying blinds until its stack is gone.
      if (missed >= MAX_MISSED_TURNS) void this.stand(seat.userId);
    }, ACTION_MS);
  }

  /* ---------------------------------------------------------------- actions */

  act(userId, message) {
    const seat = this.seats[this.actor];
    if (!seat || seat.userId !== userId) return;
    if (!this.handRunning() || this.phase === "runout") return;

    const toCall = this.currentBet - seat.bet;
    const refuse = (text) => sendToUser(userId, { t: "error", message: text });

    switch (message.action) {
      case "fold":
        seat.folded = true;
        seat.lastAction = "fold";
        break;

      case "check":
        // Checking with a bet outstanding is not a legal move, and silently
        // converting it to a call would put chips in that the player did not
        // agree to.
        if (toCall > 0) {
          refuse("You can't check. There's a bet to call.");
          return;
        }
        seat.lastAction = "check";
        break;

      case "call": {
        const amount = Math.min(toCall, seat.stack);
        seat.stack -= amount;
        seat.bet += amount;
        seat.committed += amount;
        if (seat.stack === 0) seat.allIn = true;
        seat.lastAction = amount === 0 ? "check" : "call";
        break;
      }

      case "raise": {
        // `to` is the TOTAL this player will have in on this street, not the
        // increment. Raise-by versus raise-to is the classic ambiguity, and
        // every message in this protocol uses raise-to.
        const target = Math.floor(Number(message.to));
        const maximum = seat.bet + seat.stack;

        if (!Number.isFinite(target) || target <= this.currentBet || maximum <= this.currentBet) {
          refuse("A raise has to be more than the current bet.");
          return;
        }

        // Still marked as having acted means the last raise was an all-in for less than a full
        // raise. That can be called, but it doesn't reopen the betting.
        if (seat.acted) {
          refuse("That all-in was less than a full raise, so you can only call or fold.");
          return;
        }

        // A raise must be at least the size of the last one, EXCEPT when the
        // player is going all-in for less — which is legal and does not reopen
        // the betting for players who have already acted.
        const minimumTarget = this.currentBet + this.minRaise;
        const allIn = target >= maximum;
        const amountTarget = allIn ? maximum : target;

        if (!allIn && amountTarget < minimumTarget) {
          refuse(`The smallest raise is to ${minimumTarget.toLocaleString("en-US")}.`);
          return;
        }

        const put = amountTarget - seat.bet;
        seat.stack -= put;
        seat.bet = amountTarget;
        seat.committed += put;
        if (seat.stack === 0) seat.allIn = true;
        seat.lastAction = this.currentBet === 0 ? "bet" : "raise";

        const increment = amountTarget - this.currentBet;
        // Only a FULL raise reopens the action.
        if (increment >= this.minRaise) {
          this.minRaise = increment;
          for (const other of this.actionable()) other.acted = false;
        }
        this.currentBet = amountTarget;
        break;
      }

      default:
        return;
    }

    seat.acted = true;
    seat.missedTurns = 0;
    this.advance(seat.index);
  }

  /** Moves the hand on from a seat: to the next player who has to act, or to the next street. */
  advance(from) {
    clearTimeout(this.timer);

    // Everyone folded but one — the hand is over without a showdown.
    if (this.live().length <= 1) {
      void this.finish(false);
      return;
    }

    // Someone has to act if they face a bet, or if they haven't acted yet and there is someone
    // left who could answer. A lone player against all-ins has nothing to decide, and neither
    // does a table where the blinds put everyone all in.
    const alone = this.actionable().length === 1;
    const mustAct = (seat) =>
      seat.inHand &&
      !seat.folded &&
      !seat.allIn &&
      (seat.bet < this.currentBet || (!seat.acted && !alone));

    if (this.seated().some(mustAct)) {
      this.setActor(this.nextWhere(from, mustAct));
      this.push();
      return;
    }

    this.nextStreet();
  }

  nextStreet() {
    // Move this street's bets into the pot.
    for (const seat of this.seated()) seat.bet = 0;
    this.currentBet = 0;
    this.minRaise = this.bigBlind;
    for (const seat of this.seated()) seat.acted = false;

    if (this.phase === "river") {
      void this.finish(true);
      return;
    }

    // Nobody left who can bet against anyone: turn the hands over and deal the rest of the board
    // one street at a time, so an all-in is something you get to watch.
    if (this.actionable().length <= 1) {
      this.phase = "runout";
      this.actor = null;
      this.push();
      this.timer = setTimeout(() => this.runOut(), RUNOUT_MS);
      return;
    }

    this.dealStreet();
    this.phase = { 3: "flop", 4: "turn", 5: "river" }[this.board.length];

    // Post-flop, action starts left of the button — including heads-up, where
    // that is the big blind rather than the button.
    this.advance(this.button);
  }

  dealStreet() {
    this.draw(); // burn
    const cards = this.board.length === 0 ? 3 : 1;
    for (let i = 0; i < cards; i += 1) this.board.push(this.draw());
  }

  runOut() {
    if (this.board.length >= 5) {
      void this.finish(true);
      return;
    }
    this.dealStreet();
    this.push();
    this.timer = setTimeout(() => this.runOut(), RUNOUT_MS);
  }

  /* -------------------------------------------------------------- settlement */

  async finish(showdown) {
    clearTimeout(this.timer);
    this.phase = "showdown";
    this.actor = null;

    const contributions = [
      ...this.seated().map((seat) => ({
        index: seat.index,
        committed: seat.committed,
        folded: seat.folded || !seat.inHand,
      })),
      ...this.dead,
    ].sort((a, b) => b.committed - a.committed);

    // The part of a bet nobody matched was never at risk, so it goes back before the pots are
    // built. It used to be raked and announced as a second "win".
    const [top, second] = contributions;
    const uncalled = top && !top.folded ? top.committed - (second?.committed ?? 0) : 0;
    if (uncalled > 0) {
      top.committed -= uncalled;
      const seat = this.seats[top.index];
      seat.stack += uncalled;
      seat.committed -= uncalled;
    }

    // When everyone else has folded or left, the last player takes it all, also if they hadn't
    // put anything in yet.
    const pots = showdown
      ? buildPots(contributions)
      : [
          {
            amount: contributions.reduce((sum, entry) => sum + entry.committed, 0),
            eligible: this.live().map((seat) => seat.index),
          },
        ];
    const total = pots.reduce((sum, pot) => sum + pot.amount, 0);

    // NO FLOP, NO DROP. A hand that ends preflop is not raked — otherwise the
    // house takes a cut of blinds nobody contested, which at a quiet table is a
    // slow drain on everyone's stack for no game.
    const rakeable = this.board.length >= 3;
    const rake = rakeable
      ? Math.min(Math.floor((total * this.rakeBp) / 10_000), this.rakeCap)
      : 0;

    /** seat index -> what they won, across every pot. */
    const winnings = new Map();
    const shown = [];

    if (showdown) {
      for (const seat of this.live()) {
        const result = evaluate([...seat.cards, ...this.board]);
        seat.handScore = result.score;
        shown.push({ seat: seat.index, username: seat.username, cards: seat.cards, hand: result.name, best: result.best });
      }
    }

    // Every pot pays its share of the rake, so a side pot that a short stack wins is not charged
    // the whole table's. The last one takes what rounding left over: otherwise the hand record
    // says more was raked than the players paid.
    let rakeLeft = rake;

    for (const pot of pots) {
      const potRake =
        pot === pots[pots.length - 1]
          ? Math.min(rakeLeft, pot.amount)
          : Math.floor((rake * pot.amount) / total);
      rakeLeft -= potRake;

      const prize = pot.amount - potRake;
      const contenders = pot.eligible
        .map((index) => this.seats[index])
        .filter((seat) => seat && !seat.folded);

      if (contenders.length === 0) continue;

      const topScore = Math.max(...contenders.map((seat) => seat.handScore ?? 0));
      const best = showdown
        ? contenders.filter((seat) => seat.handScore === topScore)
        : [contenders[0]];

      // Seats left of the button come first, which is who gets an odd chip.
      const fromButton = (seat) => (seat.index - this.button - 1 + this.maxSeats) % this.maxSeats;
      best.sort((a, b) => fromButton(a) - fromButton(b));

      // A split pot divides evenly; the odd chip goes to the first player left
      // of the button, which is the standard rule and beats dropping it.
      const each = Math.floor(prize / best.length);
      let remainder = prize - each * best.length;

      for (const seat of best) {
        let won = each;
        if (remainder > 0) {
          won += 1;
          remainder -= 1;
        }
        seat.stack += won;
        winnings.set(seat.index, (winnings.get(seat.index) ?? 0) + won);
      }
    }

    const winners = [...winnings].map(([index, amount]) => ({
      seat: index,
      username: this.seats[index].username,
      amount,
      hand: shown.find((entry) => entry.seat === index)?.hand ?? null,
    }));

    for (const seat of this.seated()) {
      seat.committed = 0;
      seat.bet = 0;
    }
    this.dead = [];

    this.lastResult = { winners, shown, pot: total, rake, board: [...this.board] };

    // Persist stacks and the hand record. Chips never left the table, so no
    // ledger rows are written here — the ledger records buy-ins and cash-outs,
    // which is where chips actually cross the boundary between a balance and a
    // stack.
    // Taken now, because the seats can change while this waits for the database.
    const stacks = this.seated().map((seat) => ({
      rowId: seat.rowId,
      seat: seat.index,
      username: seat.username,
      stack: seat.stack,
    }));

    try {
      await persist(async (tx) => {
        for (const seat of stacks) {
          await tx`
            update poker_seats set stack = ${seat.stack}
             where id = ${seat.rowId}
          `;
        }

        await tx`
          insert into poker_hands (table_id, hand_number, server_seed, server_seed_hash,
                                   client_seed, nonce, board, summary, pot, rake)
          values (${this.id}, ${this.handNumber}, ${this.hand.serverSeed},
                  ${this.hand.serverSeedHash}, ${this.hand.clientSeed}, ${this.hand.nonce},
                  ${tx.json(this.board)},
                  ${tx.json({ winners, shown, showdown, seats: stacks.map(({ seat, username, stack }) => ({ seat, username, stack })) })},
                  ${total}, ${rake})
        `;
      });
    } catch (error) {
      console.error("[holdem] could not persist hand", error);
    }

    this.push();

    this.timer = setTimeout(() => {
      this.phase = "waiting";
      for (const seat of this.seated()) {
        seat.inHand = false;
        seat.cards = [];
        // Anyone who busted is stood up automatically: a seat with no chips
        // blocks the table and cannot be dealt in.
        if (seat.stack <= 0 || seat.leaving) void this.stand(seat.userId);
      }

      if (this.ready().length >= 2) void this.startHand();
      else this.push();
    }, SHOWDOWN_MS);
  }

  /* ------------------------------------------------------------------- view */

  /**
   * The state as ONE recipient is allowed to see it.
   *
   * This is the only function that puts hole cards into a message, and it puts
   * in exactly two: the recipient's own, plus whatever the showdown legitimately
   * exposed. Everyone else's are reported as a count.
   */
  viewFor(userId) {
    const showdownCards = new Map(
      (this.lastResult?.shown ?? []).map((entry) => [entry.seat, entry]),
    );
    // Everyone still in is all in, so there's nothing left to hide. Hands are turned over
    // before the rest of the board, as they are at a real table.
    if (this.phase === "runout") {
      for (const seat of this.live()) showdownCards.set(seat.index, { cards: seat.cards });
    }

    const handSoFar = (seat) =>
      seat.inHand && !seat.folded && this.board.length >= 3
        ? evaluate([...seat.cards, ...this.board]).name
        : null;

    return {
      t: "holdem:state",
      tableId: this.id,
      name: this.name,
      smallBlind: this.smallBlind,
      bigBlind: this.bigBlind,
      minBuyIn: this.minBuyIn,
      maxBuyIn: this.maxBuyIn,
      phase: this.phase,
      board: this.board,
      button: this.button,
      currentBet: this.currentBet,
      minRaise: this.minRaise,
      actor: this.actor,
      // Time left rather than a clock time: the player's clock can be minutes off.
      endsIn: this.actor === null ? null : Math.max(0, this.actionDeadline - Date.now()),
      // After the hand the chips are with the winner, but the table still shows what was won.
      pot:
        this.phase === "showdown"
          ? (this.lastResult?.pot ?? 0)
          : [...this.seated(), ...this.dead].reduce((sum, entry) => sum + entry.committed, 0),
      handNumber: this.handNumber,
      // The commitment for the hand in progress. The seed itself only appears
      // in `lastResult` once the hand is complete.
      serverSeedHash: this.hand?.serverSeedHash ?? null,
      lastResult: this.lastResult
        ? { ...this.lastResult, serverSeed: this.hand?.serverSeed ?? null, clientSeed: this.hand?.clientSeed ?? null }
        : null,
      seats: this.seats.map((seat) => {
        if (!seat) return null;

        const mine = seat.userId === userId;
        const exposed = showdownCards.get(seat.index);

        return {
          index: seat.index,
          userId: seat.userId,
          username: seat.username,
          avatarHue: seat.avatarHue,
          avatarKey: seat.avatarKey,
          stack: seat.stack,
          bet: seat.bet,
          folded: seat.folded,
          allIn: seat.allIn,
          sittingOut: seat.sittingOut,
          lastAction: seat.lastAction,
          leaving: seat.leaving,
          inHand: seat.inHand,
          // False after an all-in for less than a full raise: call or fold only.
          canRaise: !seat.acted,
          cardCount: seat.cards.length,
          // The ONLY two ways a hole card reaches a client.
          cards: mine ? seat.cards : (exposed?.cards ?? null),
          hand: exposed?.hand ?? (mine || exposed ? handSoFar(seat) : null),
        };
      }),
    };
  }

  /** Sends each subscriber their own view. */
  push() {
    const { subscribersOf } = registry;
    for (const clientId of subscribersOf(this.channel)) {
      const client = registry.getClient(clientId);
      if (!client) continue;
      send(clientId, this.viewFor(client.user.id));
    }
  }

  summary() {
    return {
      id: this.id,
      name: this.name,
      smallBlind: this.smallBlind,
      bigBlind: this.bigBlind,
      minBuyIn: this.minBuyIn,
      maxBuyIn: this.maxBuyIn,
      maxSeats: this.maxSeats,
      seated: this.seated().length,
      phase: this.phase,
      createdBy: this.createdBy,
      ephemeral: this.ephemeral,
      players: this.seated().map((seat) => ({ username: seat.username, stack: seat.stack })),
    };
  }
}

/* -------------------------------------------------------------------------- */
/* Module wiring                                                               */
/* -------------------------------------------------------------------------- */

/**
 * The hub functions this module needs, injected at boot.
 *
 * `push()` has to enumerate a channel's subscribers to build a per-recipient
 * payload, which is the one thing `broadcast()` deliberately cannot do.
 */
const registry = { subscribersOf: () => [], getClient: () => null };

export function wire({ subscribersOf, getClient }) {
  registry.subscribersOf = subscribersOf;
  registry.getClient = getClient;
}

export function listTables() {
  return [...tables.values()].map((table) => table.summary());
}

export function getTable(id) {
  return tables.get(id);
}

export function viewFor(tableId, userId) {
  return tables.get(tableId)?.viewFor(userId) ?? null;
}

/* -------------------------------------------------------------------------- */
/* Player-created tables                                                       */
/* -------------------------------------------------------------------------- */

/**
 * Opens a table on a player's behalf.
 *
 * Validation is shared with the lobby form (shared/poker.mjs) so the two cannot
 * drift, and re-run HERE regardless — the form is a convenience, this is the
 * boundary.
 */
export async function createTable(user, request) {
  const name = String(request?.name ?? "").trim();
  const bigBlind = Math.floor(Number(request?.bigBlind));
  const maxSeats = Math.floor(Number(request?.maxSeats));
  const buyInBb = Math.floor(Number(request?.buyInBb));

  if (user.tableBanned) {
    return { ok: false, error: user.tableBanReason ?? "You are barred from the live tables." };
  }
  if (!hasUnlock(user.totalWagered, "liveTables", user.levelOverride)) {
    return { ok: false, error: `Opening a table unlocks at level ${UNLOCKS.liveTables}.` };
  }

  const invalid = validateTable({ name, bigBlind, maxSeats, buyInBb });
  if (invalid) return { ok: false, error: invalid };

  // ONE OPEN TABLE PER PLAYER. Without this, a single account can fill the
  // lobby with empty tables faster than the reaper clears them.
  const mine = [...tables.values()].filter((t) => t.createdBy === user.id);
  if (mine.length >= MAX_TABLES_PER_PLAYER) {
    return {
      ok: false,
      error: "You already have a table open. Close it before opening another.",
    };
  }

  const smallBlind = Math.max(1, Math.floor(bigBlind / 2));
  const minBuyIn = bigBlind * TABLE_LIMITS.minBuyInBb;
  const maxBuyIn = bigBlind * buyInBb;

  const [row] = await sql`
    insert into poker_tables
      (name, small_blind, big_blind, max_seats, min_buy_in, max_buy_in,
       rake_bp, rake_cap, enabled, sort_order, created_by, ephemeral)
    values
      (${name}, ${smallBlind}, ${bigBlind}, ${maxSeats}, ${minBuyIn}, ${maxBuyIn},
       300, ${bigBlind * 3}, true, 500, ${user.id}, true)
    returning *
  `;

  const table = new Table(row);
  tables.set(row.id, table);

  console.log(`[holdem] ${user.username} opened "${name}" (${row.id})`);
  return { ok: true, tableId: row.id };
}

/**
 * Removes a table and refunds anyone still sitting at it.
 *
 * Only ever called for ephemeral tables — a house table going away would strand
 * the lobby links pointing at it.
 */
async function destroyTable(table, reason) {
  if (!table.ephemeral) return;

  clearTimeout(table.timer);

  // Stand everybody up first, so their stacks go back to their balances rather
  // than disappearing with the row.
  for (const seat of table.seated()) {
    await table.stand(seat.userId).catch(() => {});
  }

  tables.delete(table.id);
  await sql`delete from poker_tables where id = ${table.id}`.catch(() => {});

  console.log(`[holdem] closed "${table.name}" (${reason})`);
}

/** Closes a table the caller created, if nobody else is sitting at it. */
export async function closeTable(user, tableId) {
  const table = tables.get(String(tableId));
  if (!table) return { ok: false, error: "No such table." };
  if (table.createdBy !== user.id) return { ok: false, error: "That is not your table." };

  const others = table.seated().filter((seat) => seat.userId !== user.id);
  if (others.length > 0) {
    return { ok: false, error: "Other players are still seated." };
  }

  await destroyTable(table, "closed by owner");
  return { ok: true };
}

/**
 * Sweeps away empty player tables.
 *
 * Runs on a timer rather than on the last player standing up, because a table
 * that empties mid-hand should get a grace period — people stand up to grab a
 * drink and come back, and closing the moment the last seat clears would make
 * that impossible.
 */
let reaper = null;

function startReaper() {
  reaper = setInterval(() => {
    const now = Date.now();
    for (const table of [...tables.values()]) {
      if (!table.ephemeral) continue;
      if (table.seated().length > 0) {
        table.lastActiveAt = now;
        continue;
      }
      if (now - table.lastActiveAt > IDLE_REAP_MS) {
        void destroyTable(table, "idle");
      }
    }
  }, 60_000);
}

/** Gives up this player's seats, for someone who has been disconnected too long. */
export function leaveAll(userId) {
  for (const table of tables.values()) void table.stand(userId);
}

export async function start() {
  const rows = await sql`select * from poker_tables where enabled order by sort_order`;

  for (const row of rows) {
    tables.set(row.id, new Table(row));
  }

  // Seats left behind by a restart are refunded to the players' balances. The
  // hand they were in is gone with the process, so holding the stack hostage at
  // a table nobody is sitting at helps nobody.
  const orphans = await sql`select table_id, user_id, stack from poker_seats`;
  for (const seat of orphans) {
    await sql.begin(async (tx) => {
      await tx`delete from poker_seats where table_id = ${seat.table_id} and user_id = ${seat.user_id}`;
      if (Number(seat.stack) > 0) {
        await credit(tx, seat.user_id, Number(seat.stack), "cashout", {
          note: "table closed on restart",
        });
      }
    });
  }

  startReaper();
  console.log(`[holdem] ${tables.size} tables running`);
}

export function stop() {
  clearInterval(reaper);
  for (const table of tables.values()) clearTimeout(table.timer);
}

export function stats() {
  return {
    tables: tables.size,
    seated: [...tables.values()].reduce((sum, table) => sum + table.seated().length, 0),
  };
}
