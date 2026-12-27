/**
 * Four ten-sided dice, thrown across a table.
 *
 * The roll is a number from 0.00 to 99.99, and that is just what four of these make: tens, ones,
 * tenths and hundredths. The server has already rolled. The throw itself is simulated (it slides,
 * bounces off the rail and off the other dice, and rolls without slipping), and then each die's
 * turning is worked out backwards from the side that has to end on top. So it never has to be
 * nudged at the end.
 *
 * Lengths are in die sizes and times in seconds. x is right, y is towards the player, z is up.
 */

export type Vec = [number, number, number];
/** A rotation, as three rows. */
export type Turn = [Vec, Vec, Vec];

const dot = (a: Vec, b: Vec) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a: Vec, b: Vec): Vec => [
  a[1] * b[2] - a[2] * b[1],
  a[2] * b[0] - a[0] * b[2],
  a[0] * b[1] - a[1] * b[0],
];
const unit = (a: Vec): Vec => {
  const length = Math.hypot(...a) || 1;
  return [a[0] / length, a[1] / length, a[2] / length];
};
export const apply = (m: Turn, v: Vec): Vec => [dot(m[0], v), dot(m[1], v), dot(m[2], v)];
const multiply = (a: Turn, b: Turn): Turn => {
  const column = (i: number): Vec => [b[0][i], b[1][i], b[2][i]];
  const row = (r: Vec): Vec => [dot(r, column(0)), dot(r, column(1)), dot(r, column(2))];
  return [row(a[0]), row(a[1]), row(a[2])];
};
/** Turning by `angle` around `axis`. */
function rotation(axis: Vec, angle: number): Turn {
  const [x, y, z] = axis;
  const c = Math.cos(angle);
  const s = Math.sin(angle);
  const t = 1 - c;
  return [
    [t * x * x + c, t * x * y - s * z, t * x * z + s * y],
    [t * x * y + s * z, t * y * y + c, t * y * z - s * x],
    [t * x * z - s * y, t * y * z + s * x, t * z * z + c],
  ];
}

/* ------------------------------------------------------------------ the die */

const POINT = 1.08;
const COS36 = Math.cos(Math.PI / 5);
// With this zigzag around the middle, the four corners of every side lie in one plane.
const ZIG = (POINT * (1 - COS36)) / (1 + COS36);
const belt = (k: number): Vec => {
  const angle = (((k + 10) % 10) * Math.PI) / 5;
  return [Math.cos(angle), Math.sin(angle), k % 2 === 0 ? -ZIG : ZIG];
};

export type Side = {
  corners: Vec[];
  normal: Vec;
  /** Middle of the number, and which way is up and right for it. */
  middle: Vec;
  up: Vec;
  right: Vec;
};

/** Side `n` has digit `n`. Opposite sides add up to nine, as on a real one. */
export const SIDES: Side[] = Array.from({ length: 10 }, (_, digit) => {
  const top = digit % 2 === 0;
  // Turning it around its centre takes every top side to the bottom side across from it.
  const k = top ? digit : (9 - digit + 5) % 10;
  const pole: Vec = [0, 0, top ? POINT : -POINT];
  const corners = [pole, belt(k - 1 + 10), belt(k), belt(k + 1)];
  let normal = unit(
    cross(
      [corners[1][0] - pole[0], corners[1][1] - pole[1], corners[1][2] - pole[2]],
      [corners[2][0] - pole[0], corners[2][1] - pole[1], corners[2][2] - pole[2]],
    ),
  );
  if (dot(normal, corners[2]) < 0) normal = [-normal[0], -normal[1], -normal[2]];
  const tip = corners[2];
  const middle = [0, 1, 2].map((i) => pole[i] * 0.36 + tip[i] * 0.64) as Vec;
  const up = unit([pole[0] - tip[0], pole[1] - tip[1], pole[2] - tip[2]]);
  return { corners, normal, middle, up, right: cross(up, normal) };
});

const CORNERS: Vec[] = [[0, 0, POINT], [0, 0, -POINT], ...Array.from({ length: 10 }, (_, k) => belt(k))];

/** Lies flat with `digit` on top. `yaw` is how crooked it lies. */
function lying(digit: number, yaw: number): Turn {
  const side = SIDES[digit];
  // y is towards the player, so a number that can be read has its top at -y.
  const flat: Turn = [side.right, [-side.up[0], -side.up[1], -side.up[2]], side.normal];
  return multiply(rotation([0, 0, 1], yaw), flat);
}

/* ---------------------------------------------------------------- the throw */

const STEP = 1 / 200;
const GRAVITY = 38;
const FRICTION = 10;
const SIZE = 0.98; // As a disc, for hitting the rail and each other.

export type Pose = { x: number; y: number; z: number; turn: Turn };
export type Throw = {
  /** For tens, ones, tenths and hundredths: where it is at every step. */
  dice: Pose[][];
  /** When each of the four has stopped. Tens is always the last, so nobody knows until then. */
  stops: number[];
  step: number;
  width: number;
  depth: number;
};

export function throwDice(
  digits: number[],
  width: number,
  depth: number,
  seconds: number,
  random: () => number = Math.random,
): Throw {
  let best: ReturnType<typeof slide> | null = null;
  for (let attempt = 0; attempt < 60; attempt += 1) {
    const run = slide(width, depth, random);
    if (run && (!best || run.score > best.score)) best = run;
    if (best && best.score >= 1) break;
  }
  if (!best) throw new Error("no throw found");

  // The one that stops last is the tens.
  const order = best.stops.map((_, i) => i).sort((a, b) => best.stops[b] - best.stops[a]);
  const step = (STEP * seconds) / Math.max(...best.stops);

  return {
    step,
    width,
    depth,
    stops: order.map((i) => (best.stops[i] / STEP) * step),
    dice: order.map((i, place) => {
      const track = best.tracks[i];
      const poses: Pose[] = new Array(track.length);
      let turn = lying(digits[place], (random() - 0.5) * 0.8);
      for (let n = track.length - 1; n >= 0; n -= 1) {
        const { x, y, air, spin } = track[n];
        // Whichever corner is lowest touches the cloth, so it rides up and down as it rolls.
        const lowest = Math.min(...CORNERS.map((corner) => dot(turn[2], corner)));
        poses[n] = { x, y, z: air - lowest, turn };
        const speed = Math.hypot(...spin);
        if (speed > 0) turn = multiply(rotation(unit(spin), -speed * STEP), turn);
      }
      return poses;
    }),
  };
}

/** Everything but the turning. Null when a die ends up in a silly place. */
function slide(width: number, depth: number, random: () => number) {
  const between = (low: number, high: number) => low + random() * (high - low);
  const hard = Math.sqrt(width) * 5.4;
  const dice = [0, 1, 2, 3].map((i) => ({
    x: -2 - (i % 2) * 2.1,
    y: depth * 0.5 + (i < 2 ? -1.1 : 1.1),
    air: between(1.2, 2.6),
    vx: hard * between(0.8, 1.15),
    vy: between(-0.45, 0.45) * hard,
    vz: between(-1, 4),
    spin: [between(-6, 6), between(12, 22), between(-6, 6)] as Vec,
    stop: 0,
  }));
  const tracks: { x: number; y: number; air: number; spin: Vec }[][] = [[], [], [], []];

  for (let n = 0; n < 1600; n += 1) {
    let moving = false;
    dice.forEach((die, i) => {
      const flying = die.air > 0 || die.vz !== 0;
      if (flying) {
        die.vz -= GRAVITY * STEP;
        die.air += die.vz * STEP;
        if (die.air <= 0) {
          die.air = 0;
          die.vz = die.vz < -2.4 ? -die.vz * 0.42 : 0;
          // Landing costs some speed, and from here on it rolls.
          die.vx *= 0.93;
          die.vy *= 0.93;
          die.spin = [-die.vy, die.vx, die.spin[2] * 0.4];
        }
      } else {
        const speed = Math.hypot(die.vx, die.vy);
        const left = Math.max(0, speed - FRICTION * STEP);
        const k = speed > 0 ? left / speed : 0;
        die.vx *= k;
        die.vy *= k;
        die.spin = [-die.vy, die.vx, 0];
      }
      die.x += die.vx * STEP;
      die.y += die.vy * STEP;

      // The rail. It's open on the left until the die is on the table.
      if (die.x > width - SIZE) (die.x = width - SIZE), (die.vx = -Math.abs(die.vx) * 0.6);
      if (die.x < SIZE && die.vx < 0) (die.x = SIZE), (die.vx = Math.abs(die.vx) * 0.6);
      if (die.y > depth - SIZE) (die.y = depth - SIZE), (die.vy = -Math.abs(die.vy) * 0.6);
      if (die.y < SIZE) (die.y = SIZE), (die.vy = Math.abs(die.vy) * 0.6);

      if (die.vx !== 0 || die.vy !== 0 || die.vz !== 0 || die.air > 0) {
        moving = true;
        die.stop = n + 1;
      }
      tracks[i].push({ x: die.x, y: die.y, air: die.air, spin: die.spin });
    });

    for (let i = 0; i < 4; i += 1) {
      for (let j = i + 1; j < 4; j += 1) {
        const a = dice[i];
        const b = dice[j];
        const dx = b.x - a.x;
        const dy = b.y - a.y;
        const gap = Math.hypot(dx, dy) || 0.001;
        if (gap >= SIZE * 2 || Math.abs(a.air - b.air) > 1.5) continue;
        const nx = dx / gap;
        const ny = dy / gap;
        const push = (SIZE * 2 - gap) / 2;
        a.x -= nx * push;
        a.y -= ny * push;
        b.x += nx * push;
        b.y += ny * push;
        const closing = (a.vx - b.vx) * nx + (a.vy - b.vy) * ny;
        if (closing <= 0) continue;
        const kick = closing * 0.78;
        a.vx -= nx * kick;
        a.vy -= ny * kick;
        b.vx += nx * kick;
        b.vy += ny * kick;
      }
    }
    if (!moving) break;
  }

  const inside = dice.every(
    (die) => die.x >= SIZE - 0.05 && die.x <= width - SIZE + 0.05 && die.vx === 0 && die.vy === 0,
  );
  const apart = dice.every((a, i) =>
    dice.every((b, j) => j <= i || Math.hypot(a.x - b.x, a.y - b.y) >= SIZE * 2 - 0.03),
  );
  if (!inside || !apart) return null;

  const stops = dice.map((die) => die.stop * STEP);
  const sorted = [...stops].sort((a, b) => a - b);
  // Best when they stop one after the other, with the longest wait for the last.
  const score = Math.min(1, (sorted[1] - sorted[0]) / 0.08, (sorted[2] - sorted[1]) / 0.08, (sorted[3] - sorted[2]) / 0.22);
  return { tracks, stops, score };
}

export function poseAt(run: Throw, die: number, seconds: number): Pose {
  const track = run.dice[die];
  return track[Math.max(0, Math.min(track.length - 1, Math.round(seconds / run.step)))];
}

/** Side by side in the middle, for before the first throw. */
export function lyingDice(digits: number[], width: number, depth: number): Pose[] {
  return digits.map((digit, i) => {
    const turn = lying(digit, [-0.12, 0.09, -0.06, 0.14][i]);
    const lowest = Math.min(...CORNERS.map((corner) => dot(turn[2], corner)));
    return { x: width / 2 + (i - 1.5) * Math.min(2.4, (width - 2.1) / 3), y: depth / 2, z: -lowest, turn };
  });
}
