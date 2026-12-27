/**
 * The seated tables, against a real Postgres.
 *
 *   DATABASE_URL=postgres://... npm run test:live
 *
 * It makes its own players and tables, and removes them again. Use a development database.
 *
 * The check that matters is conservation. After every scenario, and after hundreds of random
 * hands where players bet, double-click and walk out at the worst moment, the tokens in
 * balances, stacks, pots and rake have to add up to what went in.
 */
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";

// The tables pace themselves in seconds. Play 100 times faster.
const realTimeout = globalThis.setTimeout;
const SPEED = 100;
globalThis.setTimeout = (fn, ms, ...args) => realTimeout(fn, (ms ?? 0) / SPEED, ...args);
const wait = (ms) => new Promise((resolve) => realTimeout(resolve, ms));

const { sql } = await import("../realtime/db.mjs");
const hub = await import("../realtime/hub.mjs");
const holdem = await import("../realtime/holdem.mjs");
const bj = await import("../realtime/blackjack.mjs");

const START = 100_000;
const tag = `t${Date.now().toString(36)}`;
const random = (n) => Math.floor(Math.random() * n);

async function until(test, what, ms = 8_000) {
  const end = Date.now() + ms;
  while (Date.now() < end) {
    const value = await test();
    if (value) return value;
    await wait(2);
  }
  throw new Error(`timed out waiting for: ${what}`);
}

async function player(name) {
  const [row] = await sql`
    insert into users (username, display_name, password_hash, balance, avatar_hue, level_override)
    values (${`${tag}_${name}`.slice(0, 20)}, ${name}, 'x', ${START}, 1, 10) returning id
  `;
  await sql`
    insert into transactions (user_id, kind, amount, balance_after)
    values (${row.id}, 'signup', ${START}, ${START})
  `;
  const user = { id: row.id, displayName: name, username: name, avatarHue: 1, avatarKey: null, totalWagered: 0, levelOverride: 10 };
  const inbox = [];
  const clientId = hub.addClient({ readyState: 1, send: (m) => inbox.push(JSON.parse(m)) }, user);
  return { user, clientId, inbox };
}

const balances = async (players) => {
  const rows = await sql`select balance from users where id = any(${players.map((p) => p.user.id)}::uuid[])`;
  return rows.reduce((sum, row) => sum + Number(row.balance), 0);
};

/** Every balance equals the sum of its own transactions. */
async function assertLedger(players) {
  const rows = await sql`
    select u.display_name, u.balance, (select sum(amount) from transactions t where t.user_id = u.id) as ledger
      from users u where u.id = any(${players.map((p) => p.user.id)}::uuid[])
  `;
  for (const row of rows) assert.equal(Number(row.balance), Number(row.ledger), `ledger of ${row.display_name}`);
}

holdem.wire({ subscribersOf: hub.subscribersOf, getClient: hub.getClient });
bj.wire({ subscribersOf: hub.subscribersOf, getClient: hub.getClient });

const [pokerRow] = await sql`
  insert into poker_tables (name, small_blind, big_blind, max_seats, min_buy_in, max_buy_in, rake_bp, rake_cap, enabled, sort_order)
  values (${`${tag} poker`}, 5, 10, 6, 12, 1000, 300, 30, true, 1) returning id
`;
const [bjRow] = await sql`
  insert into blackjack_tables (name, min_bet, max_bet, max_seats, enabled, sort_order)
  values (${`${tag} bj`}, 10, 5000, 5, true, 1) returning id
`;
await holdem.start();
await bj.start();

const people = await Promise.all(["ann", "bob", "cat", "dan", "eve"].map(player));
const results = [];
const test = async (name, run) => {
  await run();
  results.push(name);
  console.log(`  ok    ${name}`);
};

try {
  /* ------------------------------------------------------------------ hold'em */

  const table = holdem.getTable(pokerRow.id);
  const sit = (p, seat, buyIn) => table.sit(p.clientId, p.user, seat, buyIn);
  const raked = async () => {
    const [row] = await sql`select coalesce(sum(rake), 0) as rake from poker_hands where table_id = ${pokerRow.id}`;
    return Number(row.rake);
  };
  const emptyTable = async () => {
    await until(async () => {
      for (const seat of table.seated()) await table.stand(seat.userId);
      return table.seated().length === 0;
    }, "the poker table to empty");
    await until(() => table.phase === "waiting", "the hand to end");
  };
  /** Nothing made, nothing lost, once everybody is back at the bar. */
  const assertConserved = async () => {
    await emptyTable();
    assert.equal((await balances(people)) + (await raked()), START * people.length, "tokens in = tokens out");
    await assertLedger(people);
  };
  const actor = () => table.seats[table.actor];
  const act = (action, extra = {}) => table.act(actor().userId, { action, ...extra });

  await test("pots: a short all-in only wins what it matched", async () => {
    const pots = holdem.buildPots([
      { index: 0, committed: 50, folded: false },
      { index: 1, committed: 200, folded: false },
      { index: 2, committed: 200, folded: false },
      { index: 3, committed: 80, folded: true },
    ]);
    assert.deepEqual(pots, [
      { amount: 200, eligible: [0, 1, 2] },
      { amount: 90, eligible: [1, 2] },
      { amount: 240, eligible: [1, 2] },
    ]);
  });

  await test("pots: chips only folded players matched stay in play", async () => {
    const pots = holdem.buildPots([
      { index: 0, committed: 50, folded: false },
      { index: 1, committed: 50, folded: false },
      { index: 2, committed: 90, folded: true },
    ]);
    assert.deepEqual(pots, [{ amount: 190, eligible: [0, 1] }]);
  });

  await test("standing up in the showdown doesn't pay the pot twice", async () => {
    await sit(people[0], 0, 500);
    await sit(people[1], 1, 500);
    await until(() => table.phase === "preflop", "a hand");
    const last = actor().userId;
    act("fold");
    assert.equal(table.phase, "showdown");
    const winner = table.seated().find((seat) => seat.userId !== last);
    const before = winner.stack;
    await table.stand(last);
    assert.equal(winner.stack, before);
    await assertConserved();
  });

  await test("chips of a player who leaves mid-hand stay in the pot", async () => {
    await sit(people[0], 0, 500);
    await sit(people[1], 1, 500);
    await sit(people[2], 2, 500);
    await until(() => table.phase === "preflop" && table.live().length >= 2, "a hand");
    if (table.live().length === 2) await until(() => table.phase === "preflop" && table.live().length === 3, "three players", 20_000);
    const raiser = actor().userId;
    act("raise", { to: 100 });
    await table.stand(raiser);
    assert.equal(table.viewFor(null).pot, 115);
    await assertConserved();
  });

  await test("an uncalled bet goes back and isn't raked", async () => {
    await sit(people[0], 0, 1000);
    await sit(people[1], 1, 200);
    await until(() => table.phase === "preflop", "a hand");
    while (table.handRunning() && table.phase !== "runout") {
      const seat = actor();
      if (seat.userId === people[0].user.id) act("raise", { to: seat.stack + seat.bet });
      else act("call");
    }
    await until(() => table.phase === "showdown", "the showdown");
    assert.equal(table.lastResult.pot, 400);
    assert.equal(table.board.length, 5);
    await assertConserved();
  });

  await test("blinds that put everyone all in deal the hand out", async () => {
    await sql`update poker_tables set min_buy_in = 1 where id = ${pokerRow.id}`;
    table.minBuyIn = 1;
    await sit(people[0], 0, 4);
    await sit(people[1], 1, 9);
    await until(() => table.lastResult?.shown.length === 2, "a showdown without anybody acting");
    table.minBuyIn = 12;
    await assertConserved();
  });

  await test("two missed turns give up the seat", async () => {
    await sit(people[0], 0, 500);
    await sit(people[1], 1, 500);
    await until(() => table.seated().length < 2, "an absent player to be stood up", 20_000);
    await assertConserved();
  });

  await test("300 random hands: nothing made, nothing lost", async () => {
    const end = table.handNumber + 300;
    while (table.handNumber < end) {
      for (const [index, p] of people.entries()) {
        const seated = table.seated().some((seat) => seat.userId === p.user.id);
        if (!seated && !table.seats[index] && random(3) === 0) await sit(p, index, 12 + random(400));
        else if (seated && random(40) === 0) void table.stand(p.user.id);
      }
      const seat = table.actor === null ? null : actor();
      if (seat) {
        const max = seat.bet + seat.stack;
        const roll = random(10);
        if (roll < 2) act("fold");
        else if (roll < 6) act(seat.bet === table.currentBet ? "check" : "call");
        else if (roll < 9) act("raise", { to: Math.min(max, table.currentBet + table.minRaise + random(60)) });
        else act("raise", { to: max });
        // A refused action (too small, betting not reopened) must not leave the table stuck.
        if (table.actor !== null && actor() === seat) act(seat.bet === table.currentBet ? "check" : "call");
      }
      await wait(0);
    }
    await assertConserved();
  });

  /* ---------------------------------------------------------------- blackjack */

  const bjt = bj.getTable(bjRow.id);
  /** What the house kept, from the bets it recorded. */
  const houseKept = async () => {
    const [row] = await sql`
      select coalesce(sum(stake - payout), 0) as kept from bets
       where game = 'live-blackjack' and user_id = any(${people.map((p) => p.user.id)}::uuid[])
    `;
    return Number(row.kept);
  };
  const bjIdle = async () => {
    for (const p of people) await bjt.leave(p.user.id);
    await until(() => bjt.seated().length === 0 && bjt.phase === "waiting", "the blackjack table to empty", 20_000);
  };
  const assertBj = async () => {
    await bjIdle();
    assert.equal((await balances(people)) + (await raked()) + (await houseKept()), START * people.length);
    await assertLedger(people);
    const [open] = await sql`select count(*)::int as n from blackjack_bets where table_id = ${bjRow.id} and not settled`;
    assert.equal(open.n, 0, "every bet is settled");
  };
  const [ann, bob] = people;

  await test("clicking Bet twice charges once", async () => {
    const before = await balances([ann]);
    bjt.sit(ann.clientId, ann.user, 0);
    bjt.sit(bob.clientId, bob.user, 1);
    await Promise.all([bjt.placeBet(ann.clientId, ann.user, 100), bjt.placeBet(ann.clientId, ann.user, 100)]);
    assert.equal(before - (await balances([ann])), 100);
    await assertBj();
  });

  await test("clicking Double twice doubles once", async () => {
    for (let tries = 0; tries < 60; tries += 1) {
      if (bjt.seated().length === 0) bjt.sit(ann.clientId, ann.user, 0);
      await until(() => bjt.phase === "betting", "betting");
      await bjt.placeBet(ann.clientId, ann.user, 100);
      await until(() => !["betting", "dealing"].includes(bjt.phase), "the deal");
      await bjt.takeInsurance(ann.clientId, ann.user, false);
      if (bjt.phase !== "playing") continue;
      const hand = bjt.seats[0].hands[0];
      await Promise.all([1, 2].map(() => bjt.act(ann.clientId, ann.user, { action: "double" })));
      assert.equal(hand.bet, 200);
      assert.equal(hand.cards.length, 3);
      return assertBj();
    }
    throw new Error("never got a hand to double");
  });

  await test("a player leaving on their turn doesn't freeze the table", async () => {
    for (let tries = 0; tries < 60; tries += 1) {
      if (!bjt.seats[0]) bjt.sit(ann.clientId, ann.user, 0);
      if (!bjt.seats[1]) bjt.sit(bob.clientId, bob.user, 1);
      await until(() => bjt.phase === "betting", "betting");
      await bjt.placeBet(ann.clientId, ann.user, 100);
      await bjt.placeBet(bob.clientId, bob.user, 100);
      await until(() => !["betting", "dealing"].includes(bjt.phase), "the deal");
      await bjt.takeInsurance(ann.clientId, ann.user, false);
      await bjt.takeInsurance(bob.clientId, bob.user, false);
      if (bjt.phase !== "playing" || bjt.actor?.seat !== 0) {
        await until(() => bjt.phase === "betting", "the next round");
        continue;
      }
      const round = bjt.roundNumber;
      await bjt.leave(ann.user.id);
      await until(() => bjt.phase === "betting" && bjt.roundNumber === round, "the next round");
      assert.equal(bjt.seats[0], null);
      return assertBj();
    }
    throw new Error("never got a turn to leave on");
  });

  await test("a restart refunds hands in progress", async () => {
    const before = await balances([ann]);
    bjt.sit(ann.clientId, ann.user, 0);
    bjt.sit(bob.clientId, bob.user, 1);
    await bjt.placeBet(ann.clientId, ann.user, 700);
    assert.equal(before - (await balances([ann])), 700);
    clearTimeout(bjt.timer);
    await bj.start(); // what a new process does first
    assert.equal(await balances([ann]), before);
    for (const seat of bjt.seated()) bjt.seats[seat.index] = null;
    bjt.phase = "waiting";
    // `start` made fresh tables, so carry on with the new one.
    assert.notEqual(bj.getTable(bjRow.id), bjt);
  });

  await test("300 random rounds: nothing made, nothing lost", async () => {
    const t = bj.getTable(bjRow.id);
    const end = t.roundNumber + 300;
    while (t.roundNumber < end) {
      for (const [index, p] of people.entries()) {
        const seat = t.seated().find((s) => s.userId === p.user.id);
        if (!seat && !t.seats[index] && random(2) === 0) t.sit(p.clientId, p.user, index);
        else if (seat && random(60) === 0) void t.leave(p.user.id);
        if (seat && t.phase === "betting" && seat.bet === 0) {
          void t.placeBet(p.clientId, p.user, 10 + random(90));
          if (random(4) === 0) void t.placeBet(p.clientId, p.user, 10 + random(90));
        }
        if (seat && t.phase === "insurance") void t.takeInsurance(p.clientId, p.user, random(2) === 0);
        if (seat && t.actor?.seat === seat.index) {
          const action = ["hit", "stand", "double", "split"][random(4)];
          void t.act(p.clientId, p.user, { action });
          if (random(3) === 0) void t.act(p.clientId, p.user, { action });
        }
      }
      await wait(1);
    }
    for (const p of people) await t.leave(p.user.id);
    await until(() => t.seated().length === 0 && t.phase === "waiting", "the table to empty", 20_000);
    assert.equal((await balances(people)) + (await raked()) + (await houseKept()), START * people.length);
    await assertLedger(people);
  });

  console.log(`\nPASS: ${results.length} scenarios`);
} finally {
  holdem.stop();
  bj.stop();
  await wait(50);
  await sql`delete from users where username like ${`${tag}%`}`;
  await sql`delete from poker_tables where id = ${pokerRow.id}`;
  await sql`delete from blackjack_tables where id = ${bjRow.id}`;
  await sql.end({ timeout: 2 });
}
process.exit(0);
