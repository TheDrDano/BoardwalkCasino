import { betKey, type RouletteBet } from "@shared/roulette.mjs";

type Spot = Omit<RouletteBet, "amount">;

/** Puts a chip on a spot. A second chip on the same spot stacks, and moves it last for Undo. */
export function addChip(bets: RouletteBet[], spot: Spot, chip: number): RouletteBet[] {
  if (chip <= 0) return bets;
  const there = bets.find((bet) => betKey(bet) === betKey(spot));
  const rest = bets.filter((bet) => bet !== there);
  return [
    ...rest,
    { type: spot.type, numbers: spot.numbers, index: spot.index, amount: (there?.amount ?? 0) + chip },
  ];
}

/** Takes one chip off a spot. */
export function liftChip(bets: RouletteBet[], spot: Spot, chip: number): RouletteBet[] {
  return bets.flatMap((bet) => {
    if (betKey(bet) !== betKey(spot)) return [bet];
    const left = bet.amount - Math.max(1, chip);
    return left > 0 ? [{ ...bet, amount: left }] : [];
  });
}
