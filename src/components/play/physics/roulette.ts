/**
 * A ball in a roulette wheel.
 *
 * Nothing steers it. The ball rolls round the track until it's too slow to stay up, comes down
 * the slope, may hit one of the studs, and rattles over the frets of the wheel turning the other
 * way until a pocket holds it. The server has already drawn the number, so this tries releases
 * at random until one ends there. That takes about 37 of them.
 *
 * The bowl has a radius of 100, which is about 40 cm. Angles are in radians, clockwise, and zero
 * is straight up. Times are in seconds.
 */

export const TRACK = 92;
export const ROTOR = 80;
export const RING = 65;
export const HUB = 46;
export const STUDS = 8;
export const STUD_RADIUS = 86;
export const BALL = 3.1;

const POCKETS = 37;
const G = 2450;
const SLOPE = 0.3;
const STEP = 1 / 600;
const CIRCLE = Math.PI * 2;
/** How quickly the wheel turns between spins, in radians a second. It never stops. */
export const IDLE = 0.9;
/** How many seconds the dealer needs to bring it up to speed. */
const PUSH = 1.2;
/** And how gradually it slows down again. */
const SLOWING = 2.2;
/** The ball is on the track for at least this long. */
const ROUNDS = 2.4;
const SLICE = CIRCLE / POCKETS;

const positive = (angle: number) => ((angle % CIRCLE) + CIRCLE) % CIRCLE;
/** Speeds on the track fall off like this: a little by itself, and more the faster it goes. */
const ROLLING = 0.47;
const AIR = 0.03;

export type Spot = { angle: number; radius: number; lift: number };
export type Spinning = {
  wheelAt: (time: number) => number;
  ballAt: (time: number) => Spot;
};

/** How far round the track the ball still goes in the last `t` seconds before it leaves it. */
function onTrack(leaving: number, t: number) {
  // d(speed)/dt = -(ROLLING + AIR * speed²), which has an exact answer.
  const k = Math.sqrt(ROLLING * AIR);
  const start = Math.atan(leaving * Math.sqrt(AIR / ROLLING));
  const now = Math.min(start + k * t, 1.45);
  return Math.log(Math.cos(start) / Math.cos(now)) / AIR;
}

/** Slow enough here that the slope wins from the spin. */
const LEAVING = Math.sqrt((G * SLOPE) / TRACK);

type Run = {
  points: Spot[];
  time: number;
  /** Where it left the track, and how the wheel was turned at that moment. */
  from: number;
  wheel: number;
  pocket: number;
  /** Where in the wheel it ended. */
  carried: number;
};

/** From leaving the track to lying still. `start` is how the wheel is turned at that moment. */
function comeDown(start: number, turning: number, from: number, random: () => number): Run | null {
  let wheel = start;
  let x = Math.sin(from) * TRACK;
  let y = -Math.cos(from) * TRACK;
  // The ball goes against the clock and the wheel with it.
  let vx = -Math.cos(from) * LEAVING * TRACK * 0.985;
  let vy = -Math.sin(from) * LEAVING * TRACK * 0.985;
  let lift = 0;
  let vz = 0;
  let calm = 0;
  const points: Spot[] = [];

  for (let n = 0; n < 5 / STEP; n += 1) {
    const radius = Math.hypot(x, y);
    const rx = x / radius;
    const ry = y / radius;
    // Clockwise, along the circle.
    const tx = -ry;
    const ty = rx;
    let out = vx * rx + vy * ry;
    let along = vx * tx + vy * ty;

    const flying = lift > 0 || vz > 0;
    if (flying) {
      vz -= G * STEP;
      lift += vz * STEP;
      if (lift <= 0) {
        lift = 0;
        vz = vz < -45 ? -vz * 0.4 : 0;
      }
    }

    const onWheel = radius < ROTOR;
    const surface = onWheel ? turning * radius : 0;
    if (!flying) {
      // Down the slope, and slowed (or taken along) by whatever it's rolling on.
      const deep = radius < RING;
      if (radius > 57) out -= G * SLOPE * (deep ? 1.3 : 1) * STEP;
      else if (radius < 53) out += G * SLOPE * STEP;
      const grip = G * (deep ? 0.34 : onWheel ? 0.1 : 0.012) * STEP;
      const slip = along - surface;
      along -= Math.sign(slip) * Math.min(Math.abs(slip), grip);
      out *= 1 - (deep ? 9 : 0.4) * STEP;
    }

    // The frets between the pockets.
    if (radius < RING + 1 && lift < 3.4) {
      const angle = Math.atan2(x, -y) - wheel;
      const inside = (((angle % SLICE) + SLICE) % SLICE) * radius;
      const slip = along - surface;
      const room = SLICE * radius;
      if ((inside < BALL && slip < 0) || (inside > room - BALL && slip > 0)) {
        const speed = Math.abs(slip);
        along = surface - slip * (0.3 + random() * 0.3);
        if (speed > 25) {
          vz += speed * (0.25 + random() * 0.45);
          out += (random() - 0.4) * speed * 0.35;
        }
      }
    }
    if (radius < HUB + BALL && out < 0) out = -out * 0.4;
    if (radius > TRACK && out > 0) out = -out * 0.3;

    vx = rx * out + tx * along;
    vy = ry * out + ty * along;

    if (lift < 3) {
      for (let stud = 0; stud < STUDS; stud += 1) {
        const at = ((stud + 0.5) * CIRCLE) / STUDS;
        const dx = x - Math.sin(at) * STUD_RADIUS;
        const dy = y + Math.cos(at) * STUD_RADIUS;
        const gap = Math.hypot(dx, dy);
        if (gap > BALL + 1.6) continue;
        const into = (vx * dx + vy * dy) / gap;
        if (into >= 0) continue;
        vx -= ((1.55 * dx) / gap) * into;
        vy -= ((1.55 * dy) / gap) * into;
        vz += -into * (0.2 + random() * 0.4);
      }
    }

    x += vx * STEP;
    y += vy * STEP;
    wheel += turning * STEP;
    const now = Math.hypot(x, y);
    const angle = Math.atan2(x, -y);
    points.push({ angle, radius: now, lift });

    const still = lift === 0 && now < RING - 2 && Math.abs(along - surface) < 4 && Math.abs(out) < 6;
    calm = still ? calm + 1 : 0;
    if (calm > 0.12 / STEP) {
      const carried = positive(angle - wheel);
      return { points, time: points.length * STEP, from, wheel: start, pocket: Math.floor(carried / SLICE), carried };
    }
  }
  return null;
}

/**
 * @param pocket which one to end in, counted clockwise from zero.
 * @param wheelNow how far the wheel is turned at the moment.
 * @param speedNow how quickly it's turning.
 * @param seconds when the ball has to lie still.
 */
export function spinTo(
  pocket: number,
  wheelNow: number,
  speedNow: number,
  seconds: number,
  random: () => number = Math.random,
): Spinning {
  for (let attempt = 0; attempt < 6000; attempt += 1) {
    const turning = 1.5 + random() * 1.1;
    const down = comeDown(random() * CIRCLE, turning, random() * CIRCLE, random);
    if (!down || down.pocket !== pocket) continue;
    const leavesAt = seconds - down.time;
    if (leavesAt < ROUNDS) continue;

    // Now the wheel has to be where this run had it when the ball left the track. The bowl looks
    // the same every eighth of a turn, so the run may be turned by that. What's left over is at
    // most a sixteenth, and the wheel makes that up so gradually that nobody sees it.
    const eighth = CIRCLE / STUDS;
    const pushed = wheelNow + turning * leavesAt - ((turning - speedNow) * PUSH) / 2;
    const turned = Math.round((pushed - down.wheel) / eighth) * eighth;
    const extra = down.wheel + turned - pushed;

    const wheelAt = (time: number) => {
      if (time <= 0) return wheelNow;
      const push = Math.min(time, PUSH);
      const after = Math.max(0, time - seconds);
      const part = Math.min(1, time / leavesAt);
      return (
        wheelNow +
        speedNow * push +
        ((turning - speedNow) * push * push) / (2 * PUSH) +
        turning * (time - push - after) +
        extra * part * part * (3 - 2 * part) +
        IDLE * after +
        (turning - IDLE) * SLOWING * (1 - Math.exp(-after / SLOWING))
      );
    };
    return {
      wheelAt,
      ballAt(time) {
        if (time < leavesAt) {
          const back = onTrack(LEAVING, leavesAt - Math.max(0, time));
          return { angle: down.from + turned + back, radius: TRACK, lift: 0 };
        }
        const spot = down.points[Math.floor((time - leavesAt) / STEP)];
        if (spot) return { ...spot, angle: spot.angle + turned };
        const last = down.points[down.points.length - 1];
        return { angle: wheelAt(time) + down.carried, radius: last.radius, lift: 0 };
      },
    };
  }
  throw new Error("no spin found");
}
