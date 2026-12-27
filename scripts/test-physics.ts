/** The dice and the Plinko ball have to end where the server said, and look right on the way. */
import { apply, poseAt, SIDES, throwDice } from "@/components/play/physics/dice";
import { HUB, IDLE, RING, spinTo } from "@/components/play/physics/roulette";
import { BALL, ballAt, dropBall, PEG, pegsIn, pegX, ROW_HEIGHT, slotX } from "@/components/play/physics/plinko";

let checks = 0;
function check(what: string, ok: boolean) {
  checks += 1;
  if (!ok) {
    console.error(`FAILED: ${what}`);
    process.exit(1);
  }
}
const flips = (rows: number) => Array.from({ length: rows }, () => (Math.random() < 0.5 ? 0 : 1));

/* ---------------------------------------------------------------- plinko */
let slowest = 0;
for (let rows = 8; rows <= 16; rows += 1) {
  // The two outer slots too. They're so rare that chance won't get here.
  const paths = [Array(rows).fill(0), Array(rows).fill(1), ...Array.from({ length: 120 }, () => flips(rows))];
  for (const path of paths) {
    const started = performance.now();
    const fall = dropBall(path, 3000);
    slowest = Math.max(slowest, performance.now() - started);

    const slot = path.reduce((sum, step) => sum + step, 0);
    check(`ends in slot ${slot}`, Math.abs(ballAt(fall, fall.end).x - slotX(rows, slot)) < 0.3);

    let right = 0;
    path.forEach((step, row) => {
      check("touches the right peg", fall.hits[row].row === row && fall.hits[row].peg === right + 1);
      right += step;
    });

    let before = ballAt(fall, 0);
    for (let ms = 0; ms <= fall.landed; ms += 5) {
      const ball = ballAt(fall, ms);
      check("doesn't jump", Math.hypot(ball.x - before.x, ball.y - before.y) < 0.2);
      before = ball;
      for (let row = 0; row < rows; row += 1) {
        if (Math.abs(ball.y - row * ROW_HEIGHT) > 0.5) continue;
        for (let peg = 0; peg < pegsIn(row); peg += 1) {
          const gap = Math.hypot(ball.x - pegX(row, peg), ball.y - row * ROW_HEIGHT);
          check("doesn't go through a peg", gap > BALL + PEG - 0.03);
        }
      }
    }
  }
}

/* ------------------------------------------------------------------ dice */
SIDES.forEach((side, digit) => {
  const across = SIDES[9 - digit].normal;
  check("opposite sides add up to nine", side.normal.every((n, i) => Math.abs(n + across[i]) < 1e-9));
  const [a, ...rest] = side.corners.map((corner) => corner.reduce((sum, c, i) => sum + c * side.normal[i], 0));
  check("sides are flat", rest.every((b) => Math.abs(a - b) < 1e-9));
});

for (let n = 0; n < 400; n += 1) {
  const digits = Array.from({ length: 4 }, () => Math.floor(Math.random() * 10));
  // From a phone to a wide screen.
  const [width, depth] = [[8, 6], [11, 7], [15, 7], [20, 8]][n % 4];
  const started = performance.now();
  const run = throwDice(digits, width, depth, 2.6);
  slowest = Math.max(slowest, performance.now() - started);

  check("tens stop last", run.stops[0] === Math.max(...run.stops) && Math.abs(run.stops[0] - 2.6) < 0.02);
  digits.forEach((digit, die) => {
    const { turn, x, y } = poseAt(run, die, 99);
    const heights = SIDES.map((side) => apply(turn, side.normal)[2]);
    check(`shows ${digit}`, heights.indexOf(Math.max(...heights)) === digit && heights[digit] > 0.9999);
    check("number can be read", apply(turn, SIDES[digit].up)[1] < -0.8 && apply(turn, SIDES[digit].right)[0] > 0.8);
    check("on the table", x > 0.9 && x < width - 0.9 && y > 0.9 && y < depth - 0.9);
    const still = poseAt(run, die, run.stops[die] + 0.03);
    check("stays put once it stopped", Math.hypot(still.x - x, still.y - y) < 0.01);
  });
}
/* -------------------------------------------------------------- roulette */
const circle = Math.PI * 2;
for (let n = 0; n < 37 * 8; n += 1) {
  const pocket = n % 37;
  const seconds = n % 2 ? 6 : 8;
  const wheelNow = Math.random() * 100;
  const started = performance.now();
  // From between two spins, and straight after another one.
  const speedNow = [IDLE, 2.6, 1.7][n % 3];
  const run = spinTo(pocket, wheelNow, speedNow, seconds);
  slowest = Math.max(slowest, performance.now() - started);

  check("the wheel starts where it was", Math.abs(run.wheelAt(0) - wheelNow) < 1e-9);
  for (const time of [seconds, seconds + 0.5, seconds + 20]) {
    const ball = run.ballAt(time);
    const inWheel = (((ball.angle - run.wheelAt(time)) % circle) + circle) % circle;
    check(`lies in pocket ${pocket}`, Math.floor((inWheel / circle) * 37) === pocket && ball.radius < RING && ball.radius > HUB);
  }
  // It never stops or turns back, and never jerks.
  let speed = speedNow;
  for (let time = 0; time < seconds + 15; time += 1 / 60) {
    const now = (run.wheelAt(time + 1 / 60) - run.wheelAt(time)) * 60;
    check("the wheel keeps turning", now > IDLE * 0.75 && now < 3.2);
    check("the wheel doesn't jerk", Math.abs(now - speed) < 0.06);
    speed = now;
  }
  check("it's back to its usual speed", Math.abs(speed - IDLE) < 0.02);

  let before = run.ballAt(0);
  for (let time = 0; time < seconds + 1; time += 1 / 600) {
    const ball = run.ballAt(time);
    const moved = Math.hypot(
      ball.radius * Math.sin(ball.angle) - before.radius * Math.sin(before.angle),
      ball.radius * Math.cos(ball.angle) - before.radius * Math.cos(before.angle),
    );
    check("the ball doesn't jump", moved < 5.5);
    before = ball;
  }
}
// The same number never comes the same way twice, so there's nothing to learn from an old spin.
for (let pocket = 0; pocket < 37; pocket += 1) {
  const spins = Array.from({ length: 12 }, () => spinTo(pocket, 0, IDLE, 6.5));
  const starts = spins.map((spin) => spin.ballAt(0).angle % circle);
  const middles = spins.map((spin) => spin.ballAt(4.5));
  for (let a = 0; a < spins.length; a += 1) {
    for (let b = 0; b < a; b += 1) {
      check(
        `two spins to ${pocket} differ`,
        Math.abs(starts[a] - starts[b]) > 1e-6 && Math.abs(middles[a].angle - middles[b].angle) > 1e-6,
      );
    }
  }
}
console.log(`Physics: ${checks.toLocaleString("en-US")} checks passed. The slowest took ${slowest.toFixed(0)} ms.`);
