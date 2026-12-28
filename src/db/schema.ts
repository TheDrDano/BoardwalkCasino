import {
  bigint,
  boolean,
  index,
  integer,
  jsonb,
  pgTable,
  primaryKey,
  real,
  smallint,
  text,
  timestamp,
  uniqueIndex,
  uuid,
} from "drizzle-orm/pg-core";
import { relations, sql } from "drizzle-orm";

/**
 * Boardwalk schema.
 *
 * ============================================================================
 * EVERY MONEY COLUMN IS INTEGER CREDITS. 1 chip = 1 credit — whole tokens.
 * ============================================================================
 * See shared/chips.mjs for why. `real`/`numeric` money columns are a bug here,
 * not a style choice.
 *
 * ============================================================================
 * THE BALANCE IS A CACHE. THE LEDGER IS THE TRUTH.
 * ============================================================================
 * `users.balance` exists so the header can render without summing a hundred
 * thousand rows, but every single movement of chips also writes a
 * `transactions` row carrying the signed amount and the balance that resulted.
 * The two are written in the SAME transaction, so they cannot diverge; if they
 * ever do, the ledger wins and the admin panel's reconcile view is what shows
 * it. A casino that cannot answer "where did this chip come from" is a casino
 * whose players are right to be suspicious.
 */

/* -------------------------------------------------------------------------- */
/* Accounts                                                                    */
/* -------------------------------------------------------------------------- */

export const users = pgTable(
  "users",
  {
    id: uuid("id").primaryKey().defaultRandom(),

    // Stored lowercase; the display form lives in `displayName`. A unique index
    // on the raw string would let "Dealer" and "dealer" both exist, which is
    // impersonation waiting to happen in a chat room.
    username: text("username").notNull(),
    displayName: text("display_name").notNull(),

    // Optional. There is no real money here, so there is nothing to recover and
    // no reason to demand an address to play. It exists only for the people who
    // want to be able to reset a password.
    email: text("email"),

    /**
     * Set once the address has been proved with a code.
     *
     * NULLABLE, and null does not mean "blocked". Accounts made before email
     * was required are stamped as verified by the migration, and a new account
     * whose code cannot be sent (no mail provider configured) is still usable —
     * see src/server/mail.ts. Verification gates the things worth protecting
     * from throwaway accounts, never sign-in itself.
     */
    emailVerifiedAt: timestamp("email_verified_at", { withTimezone: true }),

    /** The current six-digit code, or null once used. */
    emailCode: text("email_code"),
    emailCodeSentAt: timestamp("email_code_sent_at", { withTimezone: true }),
    /** Wrong guesses against the current code. */
    emailCodeTries: smallint("email_code_tries").notNull().default(0),

    /** Null for an account made with Google that never set a password. */
    passwordHash: text("password_hash"),

    /** Google's permanent id for this person, or null. Never match a sign-in on email. */
    googleSub: text("google_sub"),

    role: text("role").notNull().default("player"), // player | mod | admin | owner

    /** Cached; see the header comment. */
    balance: bigint("balance", { mode: "number" }).notNull().default(0),

    // Lifetime counters, maintained alongside the ledger so the leaderboard and
    // the profile page are a single row read rather than an aggregate over the
    // whole bet history.
    totalWagered: bigint("total_wagered", { mode: "number" }).notNull().default(0),
    totalWon: bigint("total_won", { mode: "number" }).notNull().default(0),
    betCount: integer("bet_count").notNull().default(0),
    biggestWin: bigint("biggest_win", { mode: "number" }).notNull().default(0),
    biggestMultiplier: real("biggest_multiplier").notNull().default(0),

    /**
     * A stable hue for the GENERATED avatar, 0..359.
     *
     * Always populated, and still used when `avatarKey` is null or the file
     * behind it has gone missing — so every player has a usable avatar without
     * anything ever having been uploaded.
     */
    avatarHue: smallint("avatar_hue").notNull().default(200),

    /**
     * Filename of an uploaded profile picture on the `casino-avatars` volume,
     * or null for the generated one.
     *
     * A KEY, NOT A URL. Storing a full URL bakes today's hostname and today's
     * serving path into every row; the day either changes, every avatar 404s and
     * the fix is a migration. The route builds the URL.
     */
    avatarKey: text("avatar_key"),

    banned: boolean("banned").notNull().default(false),
    banReason: text("ban_reason"),

    /**
     * Barred from the live tables, but NOT from the site.
     *
     * A separate flag from `banned` because they are different punishments for
     * different things. Someone who sits down at poker and abandons hand after
     * hand is ruining the game for five other people; that is worth removing
     * them from the tables over, and it is not worth taking away the twenty
     * solo games they were playing fine. Folding the two together would mean
     * the only tool is the biggest one.
     */
    tableBanned: boolean("table_banned").notNull().default(false),
    tableBanReason: text("table_ban_reason"),

    /**
     * Barred from the proxy browser, but NOT from the site.
     *
     * Same reasoning as `tableBanned`: somebody misusing the browser is worth
     * taking the browser away over, and is not worth taking away the twenty
     * games they were playing fine. Folding the two together would leave the
     * biggest tool as the only tool.
     */
    browserBanned: boolean("browser_banned").notNull().default(false),
    browserBanReason: text("browser_ban_reason"),

    /**
     * An operator-set level that replaces the derived one.
     *
     * ========================================================================
     * NULL IS THE NORMAL STATE. Level is DERIVED from total_wagered.
     * ========================================================================
     *
     * Storing a level would be a second copy of something already implied by
     * the ledger, and the two would drift. This column exists only so an
     * operator can grant access ahead of the ladder — testing a table, running
     * an event, making good on something that went wrong — without inventing
     * fake turnover to do it, which would corrupt the leaderboards and the
     * sweepstakes weighting at the same time.
     *
     * Setting it back to null returns the account to its real, earned level.
     */
    levelOverride: smallint("level_override"),
    mutedUntil: timestamp("muted_until", { withTimezone: true }),

    lastBonusAt: timestamp("last_bonus_at", { withTimezone: true }),
    /** The Daily Cache, which is a separate claim from the safety-net bonus. */
    lastCacheAt: timestamp("last_cache_at", { withTimezone: true }),
    /** Consecutive days claimed. Resets if a day is missed; drives the streak bonus. */
    cacheStreak: integer("cache_streak").notNull().default(0),
    lastSeenAt: timestamp("last_seen_at", { withTimezone: true }).notNull().defaultNow(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex("users_username_key").on(table.username),
    uniqueIndex("users_email_key")
      .on(table.email)
      .where(sql`${table.email} is not null`),
    uniqueIndex("users_google_sub_key")
      .on(table.googleSub)
      .where(sql`${table.googleSub} is not null`),
    index("users_balance_idx").on(table.balance),
    index("users_total_won_idx").on(table.totalWon),
  ],
);

export const sessions = pgTable(
  "sessions",
  {
    // The SHA-256 of the cookie token, never the token. Reading this table
    // therefore does not hand anyone a working session.
    id: text("id").primaryKey(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    userAgent: text("user_agent"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
  },
  (table) => [index("sessions_user_idx").on(table.userId)],
);

/* -------------------------------------------------------------------------- */
/* Provable fairness                                                           */
/* -------------------------------------------------------------------------- */

/**
 * One active pair per player. Rotating issues a new row and reveals the old
 * `serverSeed` by setting `revealedAt` — which is the entire point of the
 * scheme, so nothing may ever expose `serverSeed` on an unrevealed row.
 */
export const seedPairs = pgTable(
  "seed_pairs",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),

    serverSeed: text("server_seed").notNull(),
    serverSeedHash: text("server_seed_hash").notNull(),
    clientSeed: text("client_seed").notNull(),

    /** Incremented once per settled bet against this pair. */
    nonce: integer("nonce").notNull().default(0),

    active: boolean("active").notNull().default(true),
    revealedAt: timestamp("revealed_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    index("seed_pairs_user_idx").on(table.userId),
    // One active pair per player, enforced by the database rather than by
    // remembering to deactivate the old one. Two active pairs would mean two
    // nonce counters and a verifier that cannot reproduce either.
    uniqueIndex("seed_pairs_one_active")
      .on(table.userId)
      .where(sql`${table.active}`),
  ],
);

/* -------------------------------------------------------------------------- */
/* Betting                                                                     */
/* -------------------------------------------------------------------------- */

export const bets = pgTable(
  "bets",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),

    game: text("game").notNull(),

    /** Null for multiplayer rounds, which carry the table's seeds, not the player's. */
    seedPairId: uuid("seed_pair_id").references(() => seedPairs.id, { onDelete: "set null" }),
    nonce: integer("nonce"),

    stake: bigint("stake", { mode: "number" }).notNull(),
    multiplier: real("multiplier").notNull().default(0),
    payout: bigint("payout", { mode: "number" }).notNull().default(0),
    /** payout - stake. Stored rather than derived so the leaderboards can index it. */
    profit: bigint("profit", { mode: "number" }).notNull().default(0),

    /**
     * The full result: the cards dealt, the reels, the mine positions, the bet
     * selection. Enough to re-render the round and to re-verify it end to end.
     */
    detail: jsonb("detail").notNull().default({}),

    /** Set for crash / live roulette / hold'em, linking a bet to a shared round. */
    roundId: uuid("round_id"),

    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    index("bets_user_created_idx").on(table.userId, table.createdAt.desc()),
    index("bets_game_created_idx").on(table.game, table.createdAt.desc()),
    // Feeds the "biggest wins" rail without a sort over the whole table.
    index("bets_profit_idx").on(table.profit.desc()),
    index("bets_round_idx").on(table.roundId),
    index("bets_created_idx").on(table.createdAt.desc()),
  ],
);

/**
 * The audit trail for chips. Append-only by convention — nothing in the
 * application updates or deletes a row here, including the admin panel.
 */
export const transactions = pgTable(
  "transactions",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),

    // signup | bet | payout | bonus | adjustment | rake | tip | buyin | cashout
    kind: text("kind").notNull(),

    /** Signed. Negative takes chips off the player. */
    amount: bigint("amount", { mode: "number" }).notNull(),
    balanceAfter: bigint("balance_after", { mode: "number" }).notNull(),

    betId: uuid("bet_id").references(() => bets.id, { onDelete: "set null" }),
    /** Set when an operator moved the chips, so an adjustment is never anonymous. */
    actorId: uuid("actor_id").references(() => users.id, { onDelete: "set null" }),
    note: text("note"),

    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    index("transactions_user_created_idx").on(table.userId, table.createdAt.desc()),
    index("transactions_kind_idx").on(table.kind, table.createdAt.desc()),
  ],
);

/**
 * A solo round that spans more than one request — a blackjack hand awaiting a
 * hit, a mines grid part way through, a hi-lo ladder, a video poker draw.
 *
 * ============================================================================
 * THIS STATE LIVES IN POSTGRES, NOT IN THE CLIENT AND NOT IN MEMORY.
 * ============================================================================
 *
 * In the client it would be editable, and "the browser tells the server which
 * cards it drew" is not a casino, it is a text box that prints chips.
 *
 * In process memory it would not survive a redeploy, and the failure mode is
 * the worst kind: a player with chips already staked on a hand that no longer
 * exists. Here, a container restart mid-hand leaves the round exactly where it
 * was.
 *
 * The whole deck order is fixed by the seed at `start`, so every later action
 * deals from a sequence that was committed before the player acted on it.
 */
export const activeRounds = pgTable(
  "active_rounds",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    game: text("game").notNull(),

    seedPairId: uuid("seed_pair_id").references(() => seedPairs.id, { onDelete: "set null" }),
    nonce: integer("nonce").notNull(),

    stake: bigint("stake", { mode: "number" }).notNull(),
    state: jsonb("state").notNull().default({}),

    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    // One unfinished round per game per player. Enforced here rather than in the
    // handler because two concurrent /start requests race, and the loser would
    // otherwise leave an orphaned round holding a stake nobody can settle.
    uniqueIndex("active_rounds_user_game_key").on(table.userId, table.game),
  ],
);

/* -------------------------------------------------------------------------- */
/* Game catalogue                                                              */
/* -------------------------------------------------------------------------- */

/**
 * Per-game operator settings. A row per game, seeded on migrate.
 *
 * `enabled` is checked server-side on every bet, not just used to hide a tile.
 * Hiding the tile and leaving the endpoint live is how a "disabled" game keeps
 * taking bets from anyone who kept the tab open.
 */
export const gameConfigs = pgTable("game_configs", {
  key: text("key").primaryKey(),
  enabled: boolean("enabled").notNull().default(true),
  featured: boolean("featured").notNull().default(false),
  minBet: bigint("min_bet", { mode: "number" }).notNull().default(10),
  maxBet: bigint("max_bet", { mode: "number" }).notNull().default(100_000_00),
  /** Basis points. 100 = 1%. Read by the engines that support a tunable edge. */
  houseEdgeBp: integer("house_edge_bp").notNull().default(100),
  sortOrder: integer("sort_order").notNull().default(100),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
});

/* -------------------------------------------------------------------------- */
/* Multiplayer — crash                                                         */
/* -------------------------------------------------------------------------- */

/**
 * The crash round.
 *
 * The seed is committed BEFORE the betting window opens and its hash is
 * broadcast to every connected client, so the multiplier is fixed before a
 * single chip is staked. `serverSeed` is published the instant the round busts.
 */
export const crashRounds = pgTable(
  "crash_rounds",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    serverSeed: text("server_seed").notNull(),
    serverSeedHash: text("server_seed_hash").notNull(),
    /** Public and shared — every player verifies the same round. */
    clientSeed: text("client_seed").notNull(),
    nonce: integer("nonce").notNull(),

    crashPoint: real("crash_point").notNull(),
    // betting | running | crashed
    state: text("state").notNull().default("betting"),

    totalWagered: bigint("total_wagered", { mode: "number" }).notNull().default(0),
    totalPaid: bigint("total_paid", { mode: "number" }).notNull().default(0),
    playerCount: integer("player_count").notNull().default(0),

    startedAt: timestamp("started_at", { withTimezone: true }).notNull().defaultNow(),
    endedAt: timestamp("ended_at", { withTimezone: true }),
  },
  (table) => [index("crash_rounds_started_idx").on(table.startedAt.desc())],
);

export const crashBets = pgTable(
  "crash_bets",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    roundId: uuid("round_id")
      .notNull()
      .references(() => crashRounds.id, { onDelete: "cascade" }),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),

    stake: bigint("stake", { mode: "number" }).notNull(),
    /** Null = manual only. Set = the server cashes them out, so a dropped connection still pays. */
    autoCashout: real("auto_cashout"),
    cashedAt: real("cashed_at"),
    payout: bigint("payout", { mode: "number" }).notNull().default(0),

    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    index("crash_bets_round_idx").on(table.roundId),
    index("crash_bets_user_idx").on(table.userId, table.createdAt.desc()),
    // One bet per player per round. Without this, a client that fires the bet
    // message twice on a flaky connection stakes twice.
    uniqueIndex("crash_bets_one_per_round").on(table.roundId, table.userId),
  ],
);

/* -------------------------------------------------------------------------- */
/* Multiplayer — live roulette                                                 */
/* -------------------------------------------------------------------------- */

export const rouletteRounds = pgTable(
  "roulette_rounds",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    serverSeed: text("server_seed").notNull(),
    serverSeedHash: text("server_seed_hash").notNull(),
    clientSeed: text("client_seed").notNull(),
    nonce: integer("nonce").notNull(),

    /** 0..36 on a single-zero wheel. */
    pocket: smallint("pocket").notNull(),
    state: text("state").notNull().default("betting"),

    totalWagered: bigint("total_wagered", { mode: "number" }).notNull().default(0),
    totalPaid: bigint("total_paid", { mode: "number" }).notNull().default(0),

    startedAt: timestamp("started_at", { withTimezone: true }).notNull().defaultNow(),
    endedAt: timestamp("ended_at", { withTimezone: true }),
  },
  (table) => [index("roulette_rounds_started_idx").on(table.startedAt.desc())],
);

/**
 * Chips on the live roulette felt.
 *
 * ============================================================================
 * THIS TABLE EXISTS SO A RESTART CANNOT EAT A BET.
 * ============================================================================
 *
 * Live roulette debits the moment a chip is placed, as a real table does. The
 * round itself lives in the realtime process's memory — so without a row here,
 * a deploy during a 20-second betting window would take the chips and leave no
 * record that anyone had bet them. `crash_bets` exists for the same reason, and
 * both are what let the boot path refund an abandoned round.
 */
export const rouletteBets = pgTable(
  "roulette_bets",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    roundId: uuid("round_id")
      .notNull()
      .references(() => rouletteRounds.id, { onDelete: "cascade" }),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),

    /** The bet grid as placed: type, covered numbers, amount. */
    selections: jsonb("selections").notNull().default([]),
    stake: bigint("stake", { mode: "number" }).notNull(),
    payout: bigint("payout", { mode: "number" }).notNull().default(0),
    settled: boolean("settled").notNull().default(false),

    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    index("roulette_bets_round_idx").on(table.roundId),
    index("roulette_bets_user_idx").on(table.userId, table.createdAt.desc()),
  ],
);

/* -------------------------------------------------------------------------- */
/* Multiplayer — poker                                                         */
/* -------------------------------------------------------------------------- */

/**
 * A poker table.
 *
 * ============================================================================
 * TWO KINDS: HOUSE TABLES AND PLAYER TABLES.
 * ============================================================================
 *
 * House tables have `createdBy = null`, are seeded on every deploy, and never
 * go away. Player tables are created from the lobby, live only while someone is
 * using them, and are reaped once they have sat empty — otherwise a week of
 * casual use leaves a lobby of two hundred dead tables nobody will ever join.
 */
export const pokerTables = pgTable("poker_tables", {
  id: uuid("id").primaryKey().defaultRandom(),
  name: text("name").notNull(),

  /** Null for a house table. Set to the player who opened it. */
  createdBy: uuid("created_by").references(() => users.id, { onDelete: "cascade" }),

  /**
   * Player tables are removed once empty; house tables never are.
   *
   * Stored rather than derived from `createdBy` because the two questions are
   * genuinely different: an operator might want to promote a player's table to
   * permanent, and that should not require rewriting who made it.
   */
  ephemeral: boolean("ephemeral").notNull().default(false),

  /** Bumped whenever someone sits, acts or a hand completes. Drives the reaper. */
  lastActiveAt: timestamp("last_active_at", { withTimezone: true }).notNull().defaultNow(),
  smallBlind: bigint("small_blind", { mode: "number" }).notNull(),
  bigBlind: bigint("big_blind", { mode: "number" }).notNull(),
  maxSeats: smallint("max_seats").notNull().default(6),
  minBuyIn: bigint("min_buy_in", { mode: "number" }).notNull(),
  maxBuyIn: bigint("max_buy_in", { mode: "number" }).notNull(),
  /** Basis points of each pot, capped. Play money, but the sink keeps inflation down. */
  rakeBp: integer("rake_bp").notNull().default(300),
  rakeCap: bigint("rake_cap", { mode: "number" }).notNull().default(300),
  enabled: boolean("enabled").notNull().default(true),
  sortOrder: integer("sort_order").notNull().default(100),
});

/**
 * A player's chips AT THE TABLE, which are not the same chips as their balance.
 *
 * Sitting down moves credits from `users.balance` into `stack` (a `buyin`
 * ledger row); standing up moves them back (`cashout`). Keeping table stacks in
 * the main balance would mean a player could spend the chips they have already
 * committed to a hand, from another tab.
 *
 * The row survives a disconnect on purpose — dropping out mid-hand must not
 * vaporise a stack, so the seat is held and the player is folded, not removed.
 */
export const pokerSeats = pgTable(
  "poker_seats",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    tableId: uuid("table_id")
      .notNull()
      .references(() => pokerTables.id, { onDelete: "cascade" }),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    seatIndex: smallint("seat_index").notNull(),
    stack: bigint("stack", { mode: "number" }).notNull(),
    sittingOut: boolean("sitting_out").notNull().default(false),
    joinedAt: timestamp("joined_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex("poker_seats_seat_key").on(table.tableId, table.seatIndex),
    uniqueIndex("poker_seats_user_key").on(table.tableId, table.userId),
  ],
);

export const pokerHands = pgTable(
  "poker_hands",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    tableId: uuid("table_id")
      .notNull()
      .references(() => pokerTables.id, { onDelete: "cascade" }),
    handNumber: integer("hand_number").notNull(),

    serverSeed: text("server_seed").notNull(),
    serverSeedHash: text("server_seed_hash").notNull(),
    clientSeed: text("client_seed").notNull(),
    nonce: integer("nonce").notNull(),

    board: jsonb("board").notNull().default([]),
    /** Seats, holecards shown at showdown, actions, pots, winners. */
    summary: jsonb("summary").notNull().default({}),
    pot: bigint("pot", { mode: "number" }).notNull().default(0),
    rake: bigint("rake", { mode: "number" }).notNull().default(0),

    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [index("poker_hands_table_idx").on(table.tableId, table.createdAt.desc())],
);

/* -------------------------------------------------------------------------- */
/* Multiplayer — blackjack tables                                              */
/* -------------------------------------------------------------------------- */

export const blackjackTables = pgTable("blackjack_tables", {
  id: uuid("id").primaryKey().defaultRandom(),
  name: text("name").notNull(),
  minBet: bigint("min_bet", { mode: "number" }).notNull(),
  maxBet: bigint("max_bet", { mode: "number" }).notNull(),
  maxSeats: smallint("max_seats").notNull().default(5),
  /** Decks in the shoe. Reshuffled at the cut card, which the UI shows. */
  decks: smallint("decks").notNull().default(6),
  enabled: boolean("enabled").notNull().default(true),
  sortOrder: integer("sort_order").notNull().default(100),
});

/** Bets on a live hand, kept so a restart can refund them. See migration 0016. */
export const blackjackBets = pgTable(
  "blackjack_bets",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    tableId: uuid("table_id")
      .notNull()
      .references(() => blackjackTables.id, { onDelete: "cascade" }),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    /** Everything staked on the hand so far: the bet, doubles, splits and insurance. */
    stake: bigint("stake", { mode: "number" }).notNull(),
    settled: boolean("settled").notNull().default(false),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [index("blackjack_bets_open_idx").on(table.userId).where(sql`not ${table.settled}`)],
);

/* -------------------------------------------------------------------------- */
/* Sweepstakes                                                                 */
/* -------------------------------------------------------------------------- */

/**
 * A daily or weekly prize draw.
 *
 * ============================================================================
 * ENTRIES ARE NOT STORED. THEY ARE COMPUTED FROM `bets` AT DRAW TIME.
 * ============================================================================
 *
 * The obvious design is a `sweepstake_entries` table written on every settled
 * bet. That puts a second write on the hottest path in the product — a dice
 * player can settle several bets a second — to store a number that is already
 * derivable: tickets are `floor(wagered / TICKET_COST)` over the window, and
 * `bets` already has an index on `created_at`.
 *
 * Deriving it also means the draw cannot disagree with the bet history. A
 * separate counter can drift from the thing it counts; a query cannot.
 *
 * The seed is committed when the draw OPENS — before anyone has entered — and
 * revealed when it is drawn, so the winner was fixed by inputs nobody could see
 * and everybody can re-run the selection afterwards.
 */
export const sweepstakes = pgTable(
  "sweepstakes",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    /** daily | weekly */
    kind: text("kind").notNull(),

    opensAt: timestamp("opens_at", { withTimezone: true }).notNull(),
    closesAt: timestamp("closes_at", { withTimezone: true }).notNull(),

    serverSeed: text("server_seed").notNull(),
    serverSeedHash: text("server_seed_hash").notNull(),
    clientSeed: text("client_seed").notNull(),
    nonce: integer("nonce").notNull().default(0),

    prizePool: bigint("prize_pool", { mode: "number" }).notNull(),

    /** open | drawn */
    state: text("state").notNull().default("open"),

    /** [{ userId, username, tickets, place, prize }] */
    winners: jsonb("winners").notNull().default([]),
    entrantCount: integer("entrant_count").notNull().default(0),
    ticketCount: integer("ticket_count").notNull().default(0),

    drawnAt: timestamp("drawn_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    index("sweepstakes_state_idx").on(table.state, table.closesAt),
    index("sweepstakes_kind_idx").on(table.kind, table.closesAt.desc()),
    // One open draw per kind at a time. Without this, a scheduler that restarts
    // mid-open would create a second overlapping window and pay two pools for
    // the same wagering.
    uniqueIndex("sweepstakes_one_open_per_kind")
      .on(table.kind)
      .where(sql`${table.state} = 'open'`),
  ],
);

/* -------------------------------------------------------------------------- */
/* Social                                                                      */
/* -------------------------------------------------------------------------- */

export const chatMessages = pgTable(
  "chat_messages",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    room: text("room").notNull().default("lobby"),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    body: text("body").notNull(),
    deleted: boolean("deleted").notNull().default(false),
    deletedBy: uuid("deleted_by").references(() => users.id, { onDelete: "set null" }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [index("chat_room_created_idx").on(table.room, table.createdAt.desc())],
);

/**
 * User-made chat rooms.
 *
 * NOTE WHAT IS NOT HERE: a foreign key from `chat_messages.room`. The busiest
 * rooms on the site — the lobby and the one attached to each live table — have
 * no row in this table and never will, because the right to talk in them is
 * already decided by the game channel. Only a room with an owner, a password
 * and a membership list needs a row, and those are exactly the user-made ones.
 * See realtime/chat.mjs.
 */
export const chatRooms = pgTable(
  "chat_rooms",
  {
    id: uuid("id").primaryKey().defaultRandom(),

    /** The channel name AND the value in `chat_messages.room`: "room:<slug>". */
    slug: text("slug").notNull().unique(),
    name: text("name").notNull(),

    /** open | password | closed */
    visibility: text("visibility").notNull().default("open"),

    /** Scrypt, and only for `password` rooms. See shared/room-secret.mjs. */
    passwordHash: text("password_hash"),

    createdBy: uuid("created_by").references(() => users.id, { onDelete: "set null" }),
    archived: boolean("archived").notNull().default(false),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    lastMessageAt: timestamp("last_message_at", { withTimezone: true }),
  },
  (table) => [index("chat_rooms_active_idx").on(table.lastMessageAt.desc())],
);

export const chatRoomMembers = pgTable(
  "chat_room_members",
  {
    roomId: uuid("room_id")
      .notNull()
      .references(() => chatRooms.id, { onDelete: "cascade" }),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    /** owner | member */
    role: text("role").notNull().default("member"),
    joinedAt: timestamp("joined_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    primaryKey({ columns: [table.roomId, table.userId] }),
    index("chat_room_members_user_idx").on(table.userId),
  ],
);

/**
 * The proxy browser's watchdog.
 *
 * One row per request `casino-browser` made, written by the proxy through
 * `/api/browser/log`. For an https request the destination host is all there
 * is: the proxy tunnels CONNECT rather than terminating it, so it never sees
 * the path or the contents. Reading those would mean installing a root CA in
 * the browser and being able to see everything typed into it — a much larger
 * thing to own than a list of visited hosts.
 *
 * NOT joined to a user. The browser is a single shared session, not one per
 * player; see the note on /manage/browser.
 */
export const browserRequests = pgTable(
  "browser_requests",
  {
    id: uuid("id").primaryKey().defaultRandom(),

    /** connect | http */
    kind: text("kind").notNull(),
    host: text("host").notNull(),
    port: integer("port").notNull().default(0),

    /** Plain http only. An https path is inside the tunnel. */
    path: text("path"),

    /** Set when the proxy refused, with why. The interesting column. */
    refused: text("refused"),

    /** Which browser made it — the six digits from the session's URL. */
    slot: text("slot"),

    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    index("browser_requests_created_idx").on(table.createdAt.desc()),
    index("browser_requests_host_idx").on(table.host, table.createdAt.desc()),
    index("browser_requests_slot_idx").on(table.slot, table.createdAt.desc()),
  ],
);

/**
 * A player's browser session.
 *
 * Addressed as `/u/<slot>/<key>/`. Only a HASH of the key is stored — the
 * router sends a digest, never the key — so a dump of this table does not hand
 * anyone a working session. See shared/browser-policy.mjs.
 */
export const browserSessions = pgTable(
  "browser_sessions",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),

    /** The six digits in the URL. A public label, NOT a TCP port. */
    slot: text("slot").notNull(),
    keyHash: text("key_hash").notNull(),

    /** Which container in the pool this session drives. */
    poolMember: text("pool_member").notNull(),

    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
    revokedAt: timestamp("revoked_at", { withTimezone: true }),
    lastSeenAt: timestamp("last_seen_at", { withTimezone: true }),

    /**
     * Last REAL INPUT from the player, not last request from the router.
     *
     * `lastSeenAt` ticks whenever a tab is open, which an abandoned tab does
     * forever. This one only moves when somebody actually presses, clicks or
     * scrolls, so it is the only column that can tell a reader from an empty
     * chair — and the meter charges the same for both.
     */
    lastActiveAt: timestamp("last_active_at", { withTimezone: true }),

    /**
     * The instant this session is paid up to.
     *
     * The meter charges FORWARD from here in whole minutes, so a tick that
     * arrives late bills for the time that actually elapsed rather than a fixed
     * amount. A session nobody is looking at stops costing anything the moment
     * the router stops asking about it.
     */
    billedThrough: timestamp("billed_through", { withTimezone: true }),

    /** When the container had emptied itself, loaded this player's browser and started it. */
    readyAt: timestamp("ready_at", { withTimezone: true }),
    /** When the container had let go of it: saved or not, nothing of this session is in it. */
    settledAt: timestamp("settled_at", { withTimezone: true }),

    /** Running total, so the panel can show a session's cost without a join. */
    tokensSpent: bigint("tokens_spent", { mode: "number" }).notNull().default(0),

    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    index("browser_sessions_user_idx").on(table.userId, table.createdAt.desc()),
    index("browser_sessions_hash_idx").on(table.keyHash),
    index("browser_sessions_member_idx").on(table.poolMember, table.createdAt.desc()),
  ],
);

/**
 * A player's browser, kept for their next visit. No row means they never changed anything, and
 * then it's kept. The file itself is in a volume: see src/server/saved-browsers.ts.
 */
export const savedBrowsers = pgTable("saved_browsers", {
  userId: uuid("user_id")
    .primaryKey()
    .references(() => users.id, { onDelete: "cascade" }),
  keep: boolean("keep").notNull().default(true),
  savedAt: timestamp("saved_at", { withTimezone: true }),
  bytes: bigint("bytes", { mode: "number" }).notNull().default(0),
});

/**
 * Every search typed into any browser.
 *
 * Populated because each browser's default search provider points AT the
 * router — not because anything is decrypted. A search made on a search
 * engine's own https page is inside a tunnel this system does not open.
 */
export const browserSearches = pgTable(
  "browser_searches",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    sessionId: uuid("session_id").references(() => browserSessions.id, { onDelete: "set null" }),
    userId: uuid("user_id").references(() => users.id, { onDelete: "cascade" }),
    slot: text("slot"),

    term: text("term").notNull(),
    /** Set when the watchdog refused it. */
    refused: text("refused"),

    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    index("browser_searches_created_idx").on(table.createdAt.desc()),
    index("browser_searches_user_idx").on(table.userId, table.createdAt.desc()),
  ],
);

/**
 * A signup that has not proved its email yet.
 *
 * ============================================================================
 * THERE IS NO ACCOUNT UNTIL THE CODE IS ENTERED.
 * ============================================================================
 *
 * Verification used to be a redirect on an account that already existed, which
 * stopped somebody browsing and stopped nothing else — server actions and API
 * routes never render the layout, so bets, browsers and the daily cache were
 * all still reachable by simply not following it.
 *
 * A row here is a password hash and an address waiting to become an account. No
 * user row, no session, no balance, no ledger. Nothing to bypass.
 *
 * The password is HASHED here exactly as it would be in `users` — a holding
 * table is still a table, and must never be the one place a plaintext password
 * lives.
 */
export const pendingSignups = pgTable(
  "pending_signups",
  {
    id: uuid("id").primaryKey().defaultRandom(),

    username: text("username").notNull(),
    email: text("email").notNull(),
    passwordHash: text("password_hash").notNull(),

    code: text("code").notNull(),
    tries: smallint("tries").notNull().default(0),
    sentAt: timestamp("sent_at", { withTimezone: true }).notNull().defaultNow(),

    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [index("pending_signups_expires_idx").on(table.expiresAt)],
);

/**
 * Not used anymore. A browser now asks whose it is instead of waiting to be told to wipe itself.
 * Still here because removing it from this file would make the next migration drop the table.
 */
export const browserResets = pgTable("browser_resets", {
  member: text("member").primaryKey(),
  action: text("action").notNull().default("wipe"),
  requestedAt: timestamp("requested_at", { withTimezone: true }).notNull().defaultNow(),
  reason: text("reason"),
});

/**
 * Addresses that may not make a new account.
 *
 * ============================================================================
 * BANNING AN ACCOUNT DOES NOT STOP A PERSON. THIS DOES.
 * ============================================================================
 *
 * A banned account is one account. The same person signing up again a minute
 * later is the thing requiring an email was supposed to prevent, and it only
 * prevents it if the address itself is remembered.
 *
 * `value` is normalised — lowercased with any +tag removed — or a whole domain
 * written as `@example.com`. Domains matter as much as addresses: a disposable
 * mail provider is one row here and otherwise hundreds of accounts.
 */
export const bannedEmails = pgTable(
  "banned_emails",
  {
    value: text("value").primaryKey(),
    /** What was actually typed, so the list reads sensibly to a person. */
    original: text("original"),
    reason: text("reason"),
    createdBy: uuid("created_by").references(() => users.id, { onDelete: "set null" }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [index("banned_emails_created_idx").on(table.createdAt.desc())],
);

/**
 * Operator switches that must work without a deploy.
 *
 * A key-value table rather than columns, because the alternative is a migration
 * every time somebody wants a toggle — and the toggle is usually wanted at the
 * moment there is no time for one.
 */
export const settings = pgTable("settings", {
  key: text("key").primaryKey(),
  value: text("value").notNull(),
  updatedBy: uuid("updated_by").references(() => users.id, { onDelete: "set null" }),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
});

/**
 * Operator-added blocklist patterns, on top of the fixed ones in
 * shared/browser-policy.mjs.
 *
 * In the database rather than in code because the person who needs to add a
 * block is usually watching it happen and should not need a redeploy.
 */
export const browserBlocklist = pgTable(
  "browser_blocklist",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    /** search | host */
    kind: text("kind").notNull(),
    /** A regular expression, matched case-insensitively. */
    pattern: text("pattern").notNull(),
    reason: text("reason"),
    createdBy: uuid("created_by").references(() => users.id, { onDelete: "set null" }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [index("browser_blocklist_kind_idx").on(table.kind)],
);

/**
 * Operator actions. Every chip adjustment, ban, mute, game toggle and seed
 * reset lands here — the panel writes it, nothing reads it but the panel, and
 * the point is that "who gave this account 4 million chips" always has an
 * answer.
 */
export const auditLog = pgTable(
  "audit_log",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    actorId: uuid("actor_id").references(() => users.id, { onDelete: "set null" }),
    action: text("action").notNull(),
    targetType: text("target_type"),
    targetId: text("target_id"),
    meta: jsonb("meta").notNull().default({}),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [index("audit_created_idx").on(table.createdAt.desc())],
);

/* -------------------------------------------------------------------------- */
/* Relations                                                                   */
/* -------------------------------------------------------------------------- */

export const usersRelations = relations(users, ({ many }) => ({
  sessions: many(sessions),
  seedPairs: many(seedPairs),
  bets: many(bets),
  transactions: many(transactions),
}));

export const betsRelations = relations(bets, ({ one }) => ({
  user: one(users, { fields: [bets.userId], references: [users.id] }),
  seedPair: one(seedPairs, { fields: [bets.seedPairId], references: [seedPairs.id] }),
}));

export const seedPairsRelations = relations(seedPairs, ({ one, many }) => ({
  user: one(users, { fields: [seedPairs.userId], references: [users.id] }),
  bets: many(bets),
}));

/* -------------------------------------------------------------------------- */
/* Types                                                                       */
/* -------------------------------------------------------------------------- */

export type User = typeof users.$inferSelect;
export type Bet = typeof bets.$inferSelect;
export type SeedPair = typeof seedPairs.$inferSelect;
export type Transaction = typeof transactions.$inferSelect;
export type GameConfig = typeof gameConfigs.$inferSelect;
export type PokerTable = typeof pokerTables.$inferSelect;
export type BlackjackTable = typeof blackjackTables.$inferSelect;
export type ChatMessage = typeof chatMessages.$inferSelect;
export type AuditEntry = typeof auditLog.$inferSelect;
export type Sweepstake = typeof sweepstakes.$inferSelect;
export type ActiveRound = typeof activeRounds.$inferSelect;

export type Role = "player" | "mod" | "admin" | "owner";
