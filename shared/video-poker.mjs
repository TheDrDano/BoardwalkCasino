/**
 * The 9/6 Jacks or Better paytable, best hand first. Shared so the table on screen is the
 * one the engine pays from.
 */
export const PAYTABLE = [
  { key: "royalFlush", label: "Royal Flush", pays: 800 },
  { key: "straightFlush", label: "Straight Flush", pays: 50 },
  { key: "fourOfAKind", label: "Four of a Kind", pays: 25 },
  { key: "fullHouse", label: "Full House", pays: 9 },
  { key: "flush", label: "Flush", pays: 6 },
  { key: "straight", label: "Straight", pays: 4 },
  { key: "threeOfAKind", label: "Three of a Kind", pays: 3 },
  { key: "twoPair", label: "Two Pair", pays: 2 },
  { key: "jacksOrBetter", label: "Jacks or Better", pays: 1 },
];
