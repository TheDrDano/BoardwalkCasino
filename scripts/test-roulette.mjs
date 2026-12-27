/**
 * Every bet on the roulette layout, against all 37 pockets.
 *
 *   npm run test:roulette
 *
 * No randomness: a bet that pays wrong, or a spot that shouldn't exist, fails every time.
 */
import assert from "node:assert/strict";

import { coversFor, mergeBets, POCKETS, settleSpin, WHEEL_ORDER } from "../shared/roulette.mjs";

const subsets = (size) => {
  const out = [];
  const walk = (from, picked) => {
    if (picked.length === size) return void out.push(picked);
    for (let n = from; n < POCKETS; n += 1) walk(n + 1, [...picked, n]);
  };
  walk(0, []);
  return out;
};

// How many of each inside bet a European layout has, with the ones around the zero.
const spots = {
  straight: subsets(1),
  split: subsets(2),
  street: subsets(3),
  corner: subsets(4),
};
const real = Object.fromEntries(
  Object.entries(spots).map(([type, all]) => [
    type,
    all.filter((numbers) => coversFor({ type, numbers })),
  ]),
);
assert.equal(real.straight.length, 37);
assert.equal(real.split.length, 60);
assert.equal(real.street.length, 14);
assert.equal(real.corner.length, 23);

const sixlines = Array.from({ length: 31 }, (_, i) => Array.from({ length: 6 }, (_, k) => i + 1 + k));
real.sixline = sixlines.filter((numbers) => coversFor({ type: "sixline", numbers }));
assert.equal(real.sixline.length, 11);

const bets = [
  ...Object.entries(real).flatMap(([type, all]) => all.map((numbers) => ({ type, numbers }))),
  ...["column", "dozen"].flatMap((type) => [0, 1, 2].map((index) => ({ type, numbers: [], index }))),
  ...["red", "black", "odd", "even", "low", "high"].map((type) => ({ type, numbers: [] })),
].map((bet) => ({ ...bet, amount: 10 }));

// The advertised edge: over all 37 pockets every bet returns 36 of the 37 staked. The four
// numbers with zero are the one exception to look at, and at 8 to 1 they return the same.
for (const bet of bets) {
  let back = 0;
  for (let pocket = 0; pocket < POCKETS; pocket += 1) back += settleSpin([bet], pocket).totalReturn;
  assert.equal(back, 360, `${bet.type} ${bet.numbers} ${bet.index ?? ""}`);
}

// Things that aren't on the layout.
for (const bad of [
  { type: "split", numbers: [5] },
  { type: "split", numbers: [3, 4] }, // next to each other in value, not on the felt
  { type: "split", numbers: [1, 36] },
  { type: "straight", numbers: [] },
  { type: "straight", numbers: [37] },
  { type: "corner", numbers: [1, 2, 3, 4] },
  { type: "column", numbers: [], index: 3 },
  { type: "dozen", numbers: [], index: -1 },
  { type: "dozen", numbers: [] },
  { type: "jackpot", numbers: [] },
]) {
  assert.equal(coversFor(bad), null, JSON.stringify(bad));
}

assert.deepEqual([...WHEEL_ORDER].sort((a, b) => a - b), Array.from({ length: 37 }, (_, i) => i));
assert.deepEqual(
  mergeBets([
    { type: "split", numbers: [2, 1], amount: 10 },
    { type: "split", numbers: [1, 2], amount: 5 },
    { type: "red", numbers: [], amount: 1 },
  ]).map((bet) => bet.amount),
  [15, 1],
);

console.log(`PASS: ${bets.length} bets pay 36/37, and nothing else is accepted.`);
