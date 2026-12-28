"use client";

import { useState, useSyncExternalStore, type ReactNode } from "react";

import { cn } from "@/lib/utils";
import { formatChips } from "@shared/chips.mjs";
import { betKey, coversFor, RED_NUMBERS, type RouletteBet } from "@shared/roulette.mjs";

/**
 * The betting layout, shared by the solo game and the live table.
 *
 * Numbers and outside bets are ordinary buttons. Splits, corners, streets and six-lines go on
 * the lines between numbers, where they sit on a real layout. Those spots only appear for a
 * mouse or a stylus: on a phone they are smaller than a fingertip, so a tap would often place
 * a different bet from the one you meant.
 */

export type Spot = Omit<RouletteBet, "amount">;

const OUTSIDE: Array<{ type: string; label: string }> = [
  { type: "low", label: "1–18" },
  { type: "even", label: "Even" },
  { type: "red", label: "Red" },
  { type: "black", label: "Black" },
  { type: "odd", label: "Odd" },
  { type: "high", label: "19–36" },
];

function describe(spot: Spot): string {
  switch (spot.type) {
    case "straight":
      return `Number ${spot.numbers[0]}, pays 35 to 1`;
    case "split":
      return `Split ${spot.numbers.join(" and ")}, pays 17 to 1`;
    case "street":
      return `Street ${spot.numbers.join(", ")}, pays 11 to 1`;
    case "corner":
      return `Corner ${spot.numbers.join(", ")}, pays 8 to 1`;
    case "sixline":
      return `Six line ${spot.numbers[0]} to ${spot.numbers[5]}, pays 5 to 1`;
    case "column":
      return `${["Bottom", "Middle", "Top"][spot.index ?? 0]} column, pays 2 to 1`;
    case "dozen":
      return `${["First", "Second", "Third"][spot.index ?? 0]} dozen, pays 2 to 1`;
    default:
      return `${OUTSIDE.find((bet) => bet.type === spot.type)?.label}, pays 1 to 1`;
  }
}

/** Someone else at the table, with the chips they have on it. */
export type Neighbour = { userId: string; username: string; color: string; bets: RouletteBet[] };
type Stake = { userId: string; username: string; color: string; amount: number };

/** In the corners of a number, so you can still read it. The first ones to come get the best ones. */
const CORNERS = ["-left-0.5 -top-0.5", "-right-0.5 -top-0.5", "-bottom-0.5 -left-0.5"];
/** On a line there's no room but round your own chip. */
const ROUND = ["-translate-x-[95%] -translate-y-[85%]", "-translate-x-[5%] -translate-y-[85%]", "-translate-x-[95%] -translate-y-[15%]"];

function Neighbours({ stakes, on }: { stakes: Stake[]; on: "number" | "line" | "box" }) {
  const shown = stakes.length > 3 ? stakes.slice(0, 2) : stakes;
  const chips = shown.map(({ userId, username, color, amount }) => ({
    key: userId,
    username,
    color,
    text: formatChips(amount, { compact: amount >= 1_000 }),
  }));
  if (shown.length < stakes.length) {
    chips.push({ key: "more", username: "", color: "var(--color-navy)", text: `+${stakes.length - shown.length}` });
  }
  const drawn = chips.map(({ key, username, color, text }, place) => (
    <span
      key={key}
      data-player={username || undefined}
      className={cn(
        "tnum pointer-events-none flex h-5 min-w-5 items-center justify-center rounded-full border-2 border-dashed border-white/85 px-px text-[8px] font-black leading-none text-white shadow-md",
        on !== "box" && "absolute z-10",
        on === "number" && CORNERS[place],
        on === "line" && `left-1/2 top-1/2 ${ROUND[place]}`,
      )}
      style={{ background: color }}
    >
      {text}
    </span>
  ));
  return on === "box" ? (
    <span className="pointer-events-none absolute inset-x-0.5 bottom-0.5 flex justify-end -space-x-1.5 max-sm:-space-x-2.5">{drawn}</span>
  ) : (
    drawn
  );
}

/** A chip lying on the layout. Solid once it counts, see-through until you confirm it. */
function Chip({ amount, pending }: { amount: number; pending?: boolean }) {
  return (
    <span
      className={cn(
        "tnum pointer-events-none absolute left-1/2 top-1/2 z-20 flex h-6 min-w-6 -translate-x-1/2 -translate-y-1/2 items-center justify-center rounded-full border-2 border-dashed border-white bg-sunshine px-0.5 text-[9px] font-black leading-none text-navy shadow-md",
        pending && "opacity-75",
      )}
    >
      {formatChips(amount, { compact: amount >= 10_000 })}
    </span>
  );
}

const NARROW = "(max-width: 639px)";
const useNarrow = () =>
  useSyncExternalStore(
    (listener) => {
      const query = matchMedia(NARROW);
      query.addEventListener("change", listener);
      return () => query.removeEventListener("change", listener);
    },
    () => matchMedia(NARROW).matches,
    () => false,
  );

export function RouletteFelt({
  bets,
  pending = [],
  others = [],
  winner,
  disabled,
  onAdd,
  onRemove,
}: {
  /** Chips that count for the next spin. */
  bets: RouletteBet[];
  /** Chips placed but not confirmed yet. Only the live table has these. */
  pending?: RouletteBet[];
  /** Everybody else's chips. Only the live table has these. */
  others?: Neighbour[];
  /** The winning number, once the ball has landed. */
  winner: number | null;
  disabled: boolean;
  onAdd: (spot: Spot) => void;
  onRemove: (spot: Spot) => void;
}) {
  const [hover, setHover] = useState<Spot | null>(null);
  const lit = new Set(hover && !disabled ? (coversFor(hover) ?? []) : []);

  const amountOn = (list: RouletteBet[], spot: Spot) =>
    list.reduce((sum, bet) => (betKey(bet) === betKey(spot) ? sum + bet.amount : sum), 0);

  const byOthers = new Map<string, Stake[]>();
  for (const { userId, username, color, bets: theirs } of others) {
    for (const bet of theirs) {
      const key = betKey(bet);
      byOthers.set(key, [...(byOthers.get(key) ?? []), { userId, username, color, amount: bet.amount }]);
    }
  }
  const whoIsOn = (spot: Spot) =>
    (byOthers.get(betKey(spot)) ?? []).map((stake) => `${stake.username} ${formatChips(stake.amount)}`).join(", ");
  const label = (spot: Spot) => [describe(spot), whoIsOn(spot)].filter(Boolean).join(". ");

  const spotProps = (spot: Spot) => ({
    type: "button" as const,
    disabled,
    "aria-label": label(spot),
    title: label(spot),
    onClick: () => onAdd(spot),
    onContextMenu: (event: React.MouseEvent) => {
      event.preventDefault();
      if (!disabled) onRemove(spot);
    },
    onPointerEnter: () => setHover(spot),
    onPointerLeave: () => setHover(null),
  });

  const chips = (spot: Spot, on: "number" | "line" | "box") => {
    const down = amountOn(bets, spot);
    const waiting = amountOn(pending, spot);
    const theirs = byOthers.get(betKey(spot));
    return (
      <>
        {theirs ? <Neighbours stakes={theirs} on={on} /> : null}
        {down + waiting > 0 ? <Chip amount={down + waiting} pending={down === 0} /> : null}
      </>
    );
  };

  const won = (spot: Spot) =>
    winner !== null &&
    amountOn(bets, spot) > 0 &&
    (coversFor(spot) ?? []).includes(winner);

  /** An outside bet: columns, dozens and the even-money boxes. */
  const box = (spot: Spot, label: ReactNode, className: string) => (
    <button
      key={betKey(spot)}
      {...spotProps(spot)}
      className={cn(
        "relative rounded-md border border-white/40 text-xs font-black text-white transition-colors enabled:hover:bg-white/15 disabled:cursor-default",
        className,
        won(spot) && "ring-4 ring-sunshine",
      )}
    >
      {label}
      {chips(spot, "box")}
    </button>
  );

  const number = (n: number, className: string) => {
    const spot: Spot = { type: "straight", numbers: [n] };
    return (
      <button
        {...spotProps(spot)}
        className={cn(
          "tnum relative flex h-full w-full items-center justify-center rounded-md text-sm font-black text-white transition-[filter] disabled:cursor-default",
          className,
          lit.has(n) && "brightness-150",
          winner === n && "ring-4 ring-sunshine",
        )}
      >
        {n}
        {chips(spot, "number")}
      </button>
    );
  };

  /** A bet that sits on a line between numbers. `style` is relative to the number's cell. */
  const line = (spot: Spot, style: React.CSSProperties) => (
    <button
      key={betKey(spot)}
      {...spotProps(spot)}
      // The keyboard already reaches every number and outside bet. Another 100 tab stops would
      // make the layout unusable with it.
      tabIndex={-1}
      style={style}
      className={cn(
        "roulette-line absolute z-10 rounded-full enabled:hover:bg-sunshine/70",
        won(spot) && "ring-2 ring-sunshine",
      )}
    >
      {chips(spot, "line")}
    </button>
  );

  const narrow = useNarrow();
  if (narrow) {
    // Upright, as on a phone in your hand: zero on top and three numbers in a row. The lines
    // between the numbers are smaller than a fingertip, so there are only the chips that lie on
    // them already.
    const across = { left: "20%", right: "20%", bottom: "-8px", height: "12px" };
    const between = { top: "20%", bottom: "20%", left: "-8px", width: "12px" };
    const corner = { left: "-9px", bottom: "-9px", width: "14px", height: "14px" };
    const onLine = (spot: Spot, style: React.CSSProperties) =>
      amountOn(bets, spot) + amountOn(pending, spot) > 0 || byOthers.has(betKey(spot)) ? line(spot, style) : null;
    return (
      <div className="mx-auto w-full max-w-[400px] rounded-2xl border-4 border-sunshine-deep bg-table-green p-2 shadow-inner">
        <div className="mb-1 ml-[88px] h-10">{number(0, "bg-table-green-deep ring-1 ring-white/40")}</div>
        <div className="flex gap-1">
          <div className="grid w-10 shrink-0 grid-rows-6 gap-1">
            {OUTSIDE.map((bet) =>
              box(
                { type: bet.type, numbers: [] },
                bet.label,
                cn(
                  "px-0 text-[11px]",
                  bet.type === "red" && "bg-table-red",
                  bet.type === "black" && "bg-table-black",
                ),
              ),
            )}
          </div>
          <div className="grid w-10 shrink-0 grid-rows-3 gap-1">
            {["1st 12", "2nd 12", "3rd 12"].map((label, index) =>
              box({ type: "dozen", numbers: [], index }, label, "text-[11px]"),
            )}
          </div>
          <div className="grid flex-1 grid-cols-3 gap-1">
            {Array.from({ length: 36 }, (_, index) => {
              const n = index + 1;
              const last = n > 33;
              return (
                <div key={n} className="relative h-10">
                  {number(n, RED_NUMBERS.has(n) ? "bg-table-red" : "bg-table-black")}
                  {n <= 3 ? onLine({ type: "split", numbers: [0, n] }, { ...across, bottom: undefined, top: "-8px" } as React.CSSProperties) : null}
                  {last ? null : onLine({ type: "split", numbers: [n, n + 3] }, across)}
                  {n % 3 === 1 ? null : onLine({ type: "split", numbers: [n - 1, n] }, between)}
                  {n % 3 === 1 || last ? null : onLine({ type: "corner", numbers: [n - 1, n, n + 2, n + 3] }, corner)}
                  {n % 3 === 1 ? onLine({ type: "street", numbers: [n, n + 1, n + 2] }, between) : null}
                  {n % 3 === 1 && !last
                    ? onLine({ type: "sixline", numbers: [n, n + 1, n + 2, n + 3, n + 4, n + 5] }, corner)
                    : null}
                </div>
              );
            })}
          </div>
        </div>
        <div className="ml-[88px] mt-1 grid grid-cols-3 gap-1">
          {[0, 1, 2].map((index) => box({ type: "column", numbers: [], index }, "2:1", "h-9 text-[11px]"))}
        </div>
      </div>
    );
  }

  const V = { top: "20%", bottom: "20%", right: "-9px", width: "14px" }; // line to the right
  const H = { left: "20%", right: "20%", bottom: "-9px", height: "14px" }; // line below
  const X = { right: "-10px", bottom: "-10px", width: "16px", height: "16px" }; // crossing

  return (
    <div className="overflow-x-auto pb-1">
      <div className="mx-auto min-w-[560px] max-w-[760px] rounded-2xl border-4 border-sunshine-deep bg-table-green p-3 shadow-inner">
        <div className="flex gap-1">
          <div className="relative w-10 shrink-0">
            {number(0, "bg-table-green-deep ring-1 ring-white/40")}
          </div>

          <div className="grid flex-1 grid-cols-12 gap-1">
            {[3, 2, 1].map((row) =>
              Array.from({ length: 12 }, (_, column) => {
                const n = column * 3 + row;
                return (
                  <div key={n} className="relative aspect-square">
                    {number(n, RED_NUMBERS.has(n) ? "bg-table-red" : "bg-table-black")}

                    {column === 0
                      ? line({ type: "split", numbers: [0, n] }, { ...V, right: undefined, left: "-9px" })
                      : null}
                    {column < 11 ? line({ type: "split", numbers: [n, n + 3] }, V) : null}
                    {row > 1 ? line({ type: "split", numbers: [n - 1, n] }, H) : null}
                    {row > 1 && column < 11
                      ? line({ type: "corner", numbers: [n - 1, n, n + 2, n + 3] }, X)
                      : null}
                    {row === 1 ? line({ type: "street", numbers: [n, n + 1, n + 2] }, H) : null}
                    {row === 1 && column < 11
                      ? line({ type: "sixline", numbers: [n, n + 1, n + 2, n + 3, n + 4, n + 5] }, X)
                      : null}
                  </div>
                );
              }),
            )}
          </div>

          <div className="grid w-10 shrink-0 grid-rows-3 gap-1">
            {[2, 1, 0].map((index) => box({ type: "column", numbers: [], index }, "2:1", "text-[10px]"))}
          </div>
        </div>

        <div className="mx-11 mt-2 grid grid-cols-3 gap-1">
          {["1st 12", "2nd 12", "3rd 12"].map((label, index) =>
            box({ type: "dozen", numbers: [], index }, label, "h-9"),
          )}
        </div>
        <div className="mx-11 mt-1 grid grid-cols-6 gap-1">
          {OUTSIDE.map((bet) =>
            box(
              { type: bet.type, numbers: [] },
              bet.label,
              cn(
                "h-9",
                bet.type === "red" && "bg-table-red enabled:hover:bg-table-red enabled:hover:brightness-125",
                bet.type === "black" && "bg-table-black enabled:hover:bg-table-black enabled:hover:brightness-150",
              ),
            ),
          )}
        </div>
      </div>

      {/* What the pointer is on. The line keeps its height so the page doesn't jump. */}
      <p className="mt-1.5 min-h-4 text-center text-[11px] font-bold text-ink-soft" aria-hidden>
        {hover ? label(hover) : ""}
      </p>
    </div>
  );
}
