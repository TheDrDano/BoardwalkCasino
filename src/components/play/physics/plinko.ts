/**
 * A ball falling through pegs.
 *
 * The server has already said which way the ball goes at every peg. This works out a fall that
 * does exactly that and still obeys physics: between two pegs the ball is in free fall, it only
 * turns where it touches a peg, and every bounce loses energy. So nothing pushes it. Of all the
 * ways to bounce off a peg, it picks one that leads to the right side.
 *
 * The distance between two pegs is 1. Down is positive, and the first peg is at 0, 0.
 */

export const ROW_HEIGHT = 0.86;
export const BALL = 0.21;
export const PEG = 0.1;
const TOUCH = BALL + PEG;
/** How far the ball falls before the first peg. */
export const DROP = 1.1;
/** From the last row of pegs to the bottom of the slots, for the ball's centre. */
export const FLOOR = 1.05;

type Flight = { at: number; x: number; y: number; vx: number; vy: number };
export type Hit = { at: number; row: number; peg: number };
export type Fall = {
  flights: Flight[];
  hits: Hit[];
  gravity: number;
  /** When it reaches the slot. It still bounces a little after that. */
  landed: number;
  end: number;
};

/** Row `r` has three more pegs than its number, so the ball always has one on both sides. */
export const pegsIn = (row: number) => row + 3;
export const pegX = (row: number, peg: number) => peg - (row + 2) / 2;
export const slotX = (rows: number, slot: number) => slot - rows / 2;

const G = 1; // Any value does: the clock is set at the end.

/** The bounce with speed² `energy` that goes from here to there, or null when it's too slow. */
function throwTo(dx: number, dy: number, energy: number): { vx: number; vy: number; time: number } | null {
  const b = energy + G * dy;
  const root = b * b - G * G * (dx * dx + dy * dy);
  if (root < 0) return null;
  // The higher one of the two arcs, which is the one that looks like a bounce.
  const time = Math.sqrt((2 * (b + Math.sqrt(root))) / (G * G));
  return { vx: dx / time, vy: dy / time - (G * time) / 2, time };
}

/** Does the ball pass through a peg on this flight? */
function clear(x: number, y: number, vx: number, vy: number, time: number, rows: number): boolean {
  for (let i = 1; i < 24; i += 1) {
    const t = (time * i) / 24;
    const px = x + vx * t;
    const py = y + vy * t + (G * t * t) / 2;
    const near = Math.round(py / ROW_HEIGHT);
    for (let row = Math.max(0, near - 1); row <= Math.min(rows - 1, near + 1); row += 1) {
      const peg = Math.round(px + (row + 2) / 2);
      if (Math.hypot(px - pegX(row, peg), py - row * ROW_HEIGHT) < TOUCH - 0.012) return false;
    }
  }
  return true;
}

/** @param path 0 for left and 1 for right, one per row. @param landMs when it should land. */
export function dropBall(path: number[], landMs: number, random: () => number = Math.random): Fall {
  for (let attempt = 0; attempt < 200; attempt += 1) {
    const fall = tryDrop(path, landMs, random);
    if (fall) return fall;
  }
  throw new Error("no fall found");
}

function tryDrop(path: number[], landMs: number, random: () => number): Fall | null {
  const rows = path.length;
  const between = (low: number, high: number) => low + random() * (high - low);
  /** Where on the peg it lands: on the side it will leave to, as a real ball would. */
  const lean = (row: number) => (path[row] ? 1 : -1) * between(0.12, 0.75);
  const contact = (row: number, right: number, angle: number) => ({
    x: right - row / 2 + TOUCH * Math.sin(angle),
    y: row * ROW_HEIGHT - TOUCH * Math.cos(angle),
  });

  const flights: Flight[] = [];
  const hits: Hit[] = [];
  let right = 0;
  let angle = lean(0);
  let { x, y } = contact(0, 0, angle);
  let at = Math.sqrt((2 * (y + DROP)) / G);
  let energy = 2 * G * (y + DROP);
  flights.push({ at: 0, x, y: -DROP, vx: 0, vy: 0 });

  for (let row = 0; row < rows; row += 1) {
    hits.push({ at, row, peg: right + 1 });
    right += path[row];
    const last = row === rows - 1;

    let found = false;
    for (let attempt = 0; attempt < 40 && !found; attempt += 1) {
      const nextAngle = last ? 0 : lean(row + 1);
      const to = last
        ? { x: slotX(rows, right) + between(-0.12, 0.12), y: (rows - 1) * ROW_HEIGHT + FLOOR }
        : contact(row + 1, right, nextAngle);
      const kept = between(0.42, 0.68);
      const shot = throwTo(to.x - x, to.y - y, energy * kept * kept);
      if (!shot) continue;
      // Away from this peg, and into the next one.
      if (shot.vx * Math.sin(angle) - shot.vy * Math.cos(angle) <= 0.02) continue;
      const vyEnd = shot.vy + G * shot.time;
      if (!last && shot.vx * Math.sin(nextAngle) - vyEnd * Math.cos(nextAngle) >= 0) continue;
      if (!clear(x, y, shot.vx, shot.vy, shot.time, rows)) continue;

      flights.push({ at, x, y, vx: shot.vx, vy: shot.vy });
      at += shot.time;
      energy = shot.vx ** 2 + vyEnd ** 2;
      ({ x, y } = to);
      angle = nextAngle;
      found = true;
    }
    if (!found) return null;
  }

  const landed = at;
  let speed = Math.sqrt(energy);
  for (let bounce = 0; bounce < 3; bounce += 1) {
    speed *= 0.38;
    flights.push({ at, x, y, vx: 0, vy: -speed });
    at += (2 * speed) / G;
  }

  // Same fall, other clock. That's the same as choosing another strength of gravity.
  const k = landMs / landed;
  return {
    flights: flights.map((f) => ({ ...f, at: f.at * k, vx: f.vx / k, vy: f.vy / k })),
    hits: hits.map((hit) => ({ ...hit, at: hit.at * k })),
    gravity: G / (k * k),
    landed: landMs,
    end: at * k,
  };
}

export function ballAt(fall: Fall, ms: number): { x: number; y: number } {
  const clock = Math.max(0, Math.min(ms, fall.end));
  let flight = fall.flights[0];
  for (const next of fall.flights) if (next.at <= clock) flight = next;
  const t = clock - flight.at;
  return { x: flight.x + flight.vx * t, y: flight.y + flight.vy * t + (fall.gravity * t * t) / 2 };
}
