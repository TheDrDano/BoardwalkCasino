/**
 * The pier, by day and by night, and the firework over it. Limbo and Crash are always at night.
 *
 * Everything takes the canvas and its size. `up` is how far the camera has risen, in heights of
 * the picture: the pier sinks away, and the stars move much slower than that. `wheel` is where
 * the Ferris wheel stands, from left to right.
 */

type Ctx = CanvasRenderingContext2D;

/** The same "random" numbers every time, so nothing jumps between two frames. */
const noise = (n: number) => {
  const x = Math.sin(n * 127.1 + 11.7) * 43758.5453;
  return x - Math.floor(x);
};

/** Where the boards of the pier are, from the top. */
export const PIER = 0.86;

type Tones = {
  wood: string;
  hut: string;
  window: string;
  stripes: [string, string, string];
  lamp: string;
  wheel: [string, string];
  boards: [string, string];
  sea: [string, string];
  shine: [string, string];
  lit: boolean;
};

const NIGHT: Tones = {
  wood: "oklch(0.17 0.04 280)",
  hut: "oklch(0.17 0.04 280)",
  window: "oklch(0.8 0.13 78)",
  stripes: ["oklch(0.42 0.13 26)", "oklch(0.4 0.09 225)", "oklch(0.72 0.03 60)"],
  lamp: "oklch(0.9 0.12 88)",
  wheel: ["oklch(0.86 0.15 85)", "oklch(0.68 0.19 32)"],
  boards: ["oklch(0.34 0.05 45)", "oklch(0.5 0.07 55)"],
  sea: ["oklch(0.26 0.07 262)", "oklch(0.16 0.05 268)"],
  shine: ["oklch(0.86 0.13 80)", "oklch(0.7 0.16 35)"],
  lit: true,
};

const DAY: Tones = {
  wood: "oklch(0.5 0.045 250)",
  hut: "oklch(0.93 0.03 84)",
  window: "oklch(0.52 0.07 240)",
  stripes: ["oklch(0.68 0.18 30)", "oklch(0.64 0.12 224)", "oklch(0.98 0.01 84)"],
  lamp: "oklch(0.97 0.06 90)",
  wheel: ["oklch(0.8 0.15 78)", "oklch(0.67 0.18 30)"],
  boards: ["oklch(0.6 0.06 60)", "oklch(0.76 0.06 70)"],
  sea: ["oklch(0.68 0.1 222)", "oklch(0.52 0.11 236)"],
  shine: ["oklch(0.97 0.02 210)", "oklch(0.88 0.06 210)"],
  lit: false,
};

export function drawDay(ctx: Ctx, w: number, h: number, time: number, wheel = 0.17) {
  const sky = ctx.createLinearGradient(0, 0, 0, h * PIER);
  sky.addColorStop(0, "oklch(0.8 0.09 232)");
  sky.addColorStop(0.6, "oklch(0.91 0.05 215)");
  sky.addColorStop(1, "oklch(0.95 0.05 78)");
  ctx.fillStyle = sky;
  ctx.fillRect(0, 0, w, h);

  const sun = Math.min(w, h) * 0.075;
  const glow = ctx.createRadialGradient(w * 0.84, h * 0.24, sun * 0.6, w * 0.84, h * 0.24, sun * 5);
  glow.addColorStop(0, "rgba(255,244,200,.9)");
  glow.addColorStop(0.3, "rgba(255,236,180,.35)");
  glow.addColorStop(1, "rgba(255,236,180,0)");
  ctx.fillStyle = glow;
  ctx.fillRect(0, 0, w, h);
  ctx.fillStyle = "oklch(0.95 0.11 92)";
  ctx.beginPath();
  ctx.arc(w * 0.84, h * 0.24, sun, 0, Math.PI * 2);
  ctx.fill();

  for (let n = 0; n < 5; n += 1) {
    const size = (0.6 + noise(n + 4) * 0.7) * h * 0.075;
    const x = ((noise(n) + n * 0.23 + time / 260_000) % 1.2) * w - w * 0.1;
    const y = h * (0.1 + noise(n + 11) * 0.34);
    ctx.fillStyle = "rgba(255,255,255,.82)";
    for (const [dx, dy, r] of [[-1.5, 0.25, 0.65], [-0.6, -0.15, 0.95], [0.5, -0.3, 1.1], [1.5, 0.1, 0.8]]) {
      ctx.beginPath();
      ctx.arc(x + dx * size, y + dy * size, r * size, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.fillRect(x - size * 1.5, y + size * 0.2, size * 3, size * 0.7);
  }

  ctx.strokeStyle = "oklch(0.42 0.04 250)";
  ctx.lineWidth = Math.max(1.2, h / 260);
  ctx.lineCap = "round";
  for (let n = 0; n < 4; n += 1) {
    const x = ((noise(n + 30) + time / (70_000 + n * 9_000)) % 1.1) * w;
    const y = h * (0.2 + noise(n + 40) * 0.25) + Math.sin(time / 900 + n) * 4;
    const wing = h * 0.018 * (1 + 0.5 * Math.sin(time / 170 + n * 2));
    ctx.beginPath();
    ctx.moveTo(x - h * 0.03, y - wing);
    ctx.quadraticCurveTo(x - h * 0.012, y - wing, x, y);
    ctx.quadraticCurveTo(x + h * 0.012, y - wing, x + h * 0.03, y - wing);
    ctx.stroke();
  }

  drawPier(ctx, w, h, h * PIER, time, wheel, DAY);
}

export function drawNight(ctx: Ctx, w: number, h: number, time: number, up = 0, wheel = 0.17) {
  const sky = ctx.createLinearGradient(0, 0, 0, h);
  const dusk = Math.max(0, 1 - up * 0.8);
  sky.addColorStop(0, "oklch(0.17 0.06 275)");
  sky.addColorStop(0.55, `oklch(${0.22 + dusk * 0.06} ${0.07 + dusk * 0.03} ${285 + dusk * 15})`);
  sky.addColorStop(1, `oklch(${0.25 + dusk * 0.25} ${0.08 + dusk * 0.07} ${290 + dusk * 75})`);
  ctx.fillStyle = sky;
  ctx.fillRect(0, 0, w, h);

  for (let n = 0; n < 110; n += 1) {
    const y = (noise(n + 300) + up * (0.12 + noise(n) * 0.16)) % 1;
    const x = noise(n);
    const twinkle = 0.55 + 0.45 * Math.sin(time / (500 + noise(n + 50) * 900) + n);
    const size = 0.6 + noise(n + 100) ** 4 * 1.8;
    ctx.globalAlpha = twinkle * Math.min(1, (1 - y) * 1.4 + up * 0.4);
    ctx.fillStyle = "white";
    ctx.beginPath();
    ctx.arc(x * w, y * h, size, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.globalAlpha = 1;

  const moonY = h * (0.2 + up * 0.1);
  const moon = Math.min(w, h) * 0.055;
  if (moonY < h + moon) {
    const glow = ctx.createRadialGradient(w * 0.84, moonY, moon * 0.5, w * 0.84, moonY, moon * 4);
    glow.addColorStop(0, "rgba(255,240,205,.34)");
    glow.addColorStop(0.25, "rgba(255,240,205,.17)");
    glow.addColorStop(0.55, "rgba(255,240,205,.05)");
    glow.addColorStop(1, "rgba(255,240,205,0)");
    ctx.fillStyle = glow;
    ctx.fillRect(0, 0, w, h);
    ctx.fillStyle = "oklch(0.95 0.04 90)";
    ctx.beginPath();
    ctx.arc(w * 0.84, moonY, moon, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = "rgba(150,130,100,.22)";
    for (const [x, y, r] of [[-0.3, -0.2, 0.22], [0.25, 0.3, 0.28], [0.35, -0.35, 0.14]]) {
      ctx.beginPath();
      ctx.arc(w * 0.84 + x * moon, moonY + y * moon, r * moon, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  const ground = h * (PIER + up);
  if (ground < h * 1.5) drawPier(ctx, w, h, ground, time, wheel);
}

function drawPier(ctx: Ctx, w: number, h: number, ground: number, time: number, wheel: number, tones = NIGHT) {
  const unit = Math.min(w / 900, h / 460);
  const dark = tones.wood;
  const [red, blue, white] = tones.stripes;

  /* The Ferris wheel */
  const cx = w * wheel;
  const radius = 92 * unit;
  const cy = ground - radius - 26 * unit;
  ctx.strokeStyle = dark;
  ctx.lineWidth = 5 * unit;
  ctx.beginPath();
  ctx.moveTo(cx - 48 * unit, ground);
  ctx.lineTo(cx, cy);
  ctx.lineTo(cx + 48 * unit, ground);
  ctx.stroke();
  ctx.lineWidth = 3 * unit;
  ctx.beginPath();
  ctx.arc(cx, cy, radius, 0, Math.PI * 2);
  ctx.stroke();
  const turned = time / 9000;
  for (let n = 0; n < 12; n += 1) {
    const angle = turned + (n * Math.PI) / 6;
    const x = cx + Math.cos(angle) * radius;
    const y = cy + Math.sin(angle) * radius;
    ctx.lineWidth = 1.5 * unit;
    ctx.beginPath();
    ctx.moveTo(cx, cy);
    ctx.lineTo(x, y);
    ctx.stroke();
    ctx.fillStyle = dark;
    ctx.fillRect(x - 6 * unit, y + 2 * unit, 12 * unit, 10 * unit);
    for (let light = 1; light <= 3; light += 1) {
      bulb(
        ctx,
        cx + (x - cx) * (light / 3),
        cy + (y - cy) * (light / 3),
        2.2 * unit,
        (n + light + Math.floor(time / 400)) % 3 === 0 ? tones.wheel[0] : tones.wheel[1],
        tones.lit,
      );
    }
  }

  /* Tents and a string of lamps */
  for (const [x, size, stripe] of [
    [0.36, 54, red],
    [0.44, 40, blue],
    [0.68, 46, blue],
    [0.76, 60, red],
  ] as const) {
    const s = size * unit;
    ctx.fillStyle = tones.hut;
    ctx.fillRect(w * x - s * 0.7, ground - s * 0.7, s * 1.4, s * 0.7);
    ctx.fillStyle = tones.window;
    ctx.fillRect(w * x - s * 0.28, ground - s * 0.46, s * 0.56, s * 0.46);
    for (let strip = 0; strip < 6; strip += 1) {
      ctx.fillStyle = strip % 2 ? white : stripe;
      ctx.beginPath();
      ctx.moveTo(w * x, ground - s * 1.35);
      ctx.lineTo(w * x + (strip / 6 - 0.5) * s * 1.7, ground - s * 0.66);
      ctx.lineTo(w * x + ((strip + 1) / 6 - 0.5) * s * 1.7, ground - s * 0.66);
      ctx.fill();
    }
  }
  const posts = 9;
  ctx.strokeStyle = dark;
  ctx.lineWidth = 2 * unit;
  for (let n = 0; n < posts; n += 1) {
    const from = (n / (posts - 1)) * w;
    const to = ((n + 1) / (posts - 1)) * w;
    const top = ground - 46 * unit;
    ctx.beginPath();
    ctx.moveTo(from, ground);
    ctx.lineTo(from, top);
    ctx.quadraticCurveTo((from + to) / 2, top + 26 * unit, to, top);
    ctx.stroke();
    for (let lamp = 0; lamp <= 5; lamp += 1) {
      const t = lamp / 5;
      bulb(ctx, from + (to - from) * t, top + 2 * t * (1 - t) * 26 * unit, 2.4 * unit, tones.lamp, tones.lit);
    }
  }

  /* The boards, and the sea below them */
  ctx.fillStyle = tones.boards[0];
  ctx.fillRect(0, ground, w, 9 * unit);
  ctx.fillStyle = tones.boards[1];
  ctx.fillRect(0, ground, w, 2.5 * unit);
  const sea = ctx.createLinearGradient(0, ground, 0, ground + h * 0.2);
  sea.addColorStop(0, tones.sea[0]);
  sea.addColorStop(1, tones.sea[1]);
  ctx.fillStyle = sea;
  ctx.fillRect(0, ground + 9 * unit, w, h);
  ctx.fillStyle = dark;
  for (let n = 0; n < 16; n += 1) ctx.fillRect(((n + 0.5) / 16) * w, ground + 9 * unit, 6 * unit, h * 0.2);
  for (let n = 0; n < 46; n += 1) {
    const deep = noise(n + 20) * h * 0.14;
    ctx.globalAlpha = 0.16 + 0.2 * Math.sin(time / 700 + n * 2.3) ** 2;
    ctx.fillStyle = n % 3 ? tones.shine[0] : tones.shine[1];
    ctx.fillRect(noise(n) * w + Math.sin(time / 1300 + n) * 5, ground + 16 * unit + deep, (14 + noise(n + 9) * 34) * unit, 1.6);
  }
  ctx.globalAlpha = 1;
}

function bulb(ctx: Ctx, x: number, y: number, radius: number, fill: string, lit: boolean) {
  ctx.fillStyle = fill;
  if (lit) {
    ctx.globalAlpha = 0.25;
    ctx.beginPath();
    ctx.arc(x, y, radius * 2.6, 0, Math.PI * 2);
    ctx.fill();
    ctx.globalAlpha = 1;
  }
  ctx.beginPath();
  ctx.arc(x, y, radius, 0, Math.PI * 2);
  ctx.fill();
}

/** `angle` is where it's going: 0 is to the right and -90° straight up. `burning` false is on the ground. */
export function drawRocket(ctx: Ctx, x: number, y: number, angle: number, size: number, time: number, burning = true) {
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(angle + Math.PI / 2);
  ctx.scale(size, size);

  if (burning) {
    const flicker = 1 + 0.25 * Math.sin(time / 21) + 0.15 * Math.sin(time / 13);
    const glow = ctx.createRadialGradient(0, 22, 0, 0, 22, 46);
    glow.addColorStop(0, "rgba(255,190,90,.6)");
    glow.addColorStop(1, "rgba(255,150,60,0)");
    ctx.fillStyle = glow;
    ctx.fillRect(-50, -30, 100, 100);
    for (const [wide, long, fill] of [
      [6, 34, "oklch(0.66 0.21 38)"],
      [4, 23, "oklch(0.86 0.17 85)"],
      [2, 13, "white"],
    ] as const) {
      ctx.fillStyle = fill;
      ctx.beginPath();
      ctx.moveTo(-wide, 14);
      ctx.quadraticCurveTo(-wide, 14 + (long * flicker) / 2, 0, 14 + long * flicker);
      ctx.quadraticCurveTo(wide, 14 + (long * flicker) / 2, wide, 14);
      ctx.fill();
    }
  }

  ctx.fillStyle = "oklch(0.7 0.07 65)";
  ctx.fillRect(7, -2, 2.4, 40); // The stick.
  ctx.beginPath();
  ctx.roundRect(-8, -15, 16, 30, 2);
  ctx.save();
  ctx.clip();
  ctx.fillStyle = "oklch(0.97 0.02 85)";
  ctx.fillRect(-8, -15, 16, 30);
  ctx.fillStyle = "oklch(0.6 0.21 28)";
  for (let stripe = -2; stripe < 4; stripe += 1) {
    ctx.beginPath();
    ctx.moveTo(-8, stripe * 12);
    ctx.lineTo(8, stripe * 12 - 9);
    ctx.lineTo(8, stripe * 12 - 3);
    ctx.lineTo(-8, stripe * 12 + 6);
    ctx.fill();
  }
  const shade = ctx.createLinearGradient(-8, 0, 8, 0);
  shade.addColorStop(0, "rgba(255,255,255,.35)");
  shade.addColorStop(0.4, "rgba(0,0,0,0)");
  shade.addColorStop(1, "rgba(0,0,0,.4)");
  ctx.fillStyle = shade;
  ctx.fillRect(-8, -15, 16, 30);
  ctx.restore();
  ctx.fillStyle = "oklch(0.82 0.15 80)";
  ctx.beginPath();
  ctx.moveTo(-11, -14);
  ctx.lineTo(0, -34);
  ctx.lineTo(11, -14);
  ctx.fill();
  ctx.restore();
}

/** The sparks it leaves behind. `path` gives where it was, `back` milliseconds ago. */
export function drawSparks(ctx: Ctx, time: number, path: (back: number) => { x: number; y: number } | null, size: number) {
  for (let n = 0; n < 60; n += 1) {
    const life = 900;
    const born = Math.floor(time / 15) - n;
    const age = time - born * 15;
    const from = path(age);
    if (!from || age > life) continue;
    const fade = 1 - age / life;
    const drift = (noise(born) - 0.5) * 60 * size * (age / life);
    ctx.globalAlpha = fade * 0.9;
    ctx.fillStyle = noise(born + 7) > 0.45 ? "oklch(0.88 0.15 85)" : "oklch(0.7 0.2 40)";
    ctx.beginPath();
    ctx.arc(from.x + drift, from.y + (age / life) ** 2 * 60 * size, (0.8 + noise(born + 3) * 1.8) * size * (0.4 + fade), 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.globalAlpha = 1;
}

const COLORS = ["oklch(0.72 0.21 28)", "oklch(0.87 0.17 88)", "oklch(0.78 0.14 215)", "oklch(0.8 0.19 145)", "oklch(0.72 0.2 330)", "white"];

/**
 * The bang. `age` is the time since, in milliseconds. A `dud` is what's left of one that didn't
 * get high enough: a puff of smoke and a few sparks.
 */
export function drawBurst(ctx: Ctx, x: number, y: number, age: number, size: number, seed: number, dud = false) {
  if (age < 0) return;
  const t = age / 1000;
  if (age < 260) {
    const flash = ctx.createRadialGradient(x, y, 0, x, y, size * (dud ? 0.5 : 1.7));
    flash.addColorStop(0, `rgba(255,250,225,${0.95 * (1 - age / 260)})`);
    flash.addColorStop(1, "rgba(255,200,120,0)");
    ctx.fillStyle = flash;
    ctx.fillRect(x - size * 2, y - size * 2, size * 4, size * 4);
  }
  if (dud) {
    for (let n = 0; n < 9; n += 1) {
      const angle = noise(n + seed) * Math.PI * 2;
      const far = size * 0.32 * (1 - Math.exp(-3 * t)) * (0.4 + noise(n + seed + 9));
      ctx.fillStyle = `rgba(150,145,165,${Math.max(0, 0.42 * (1 - t / 1.7))})`;
      ctx.beginPath();
      ctx.arc(x + Math.cos(angle) * far, y + Math.sin(angle) * far - t * size * 0.18, size * (0.1 + t * 0.13), 0, Math.PI * 2);
      ctx.fill();
    }
  }

  const count = dud ? 26 : 150;
  const fade = Math.max(0, 1 - t / (dud ? 1 : 1.9));
  if (fade === 0) return;
  const main = Math.floor(noise(seed) * 5);
  const at = (reach: number, angle: number, when: number) => {
    // Slowed down by the air, and then pulled down.
    const far = reach * (1 - Math.exp(-3.2 * when));
    return [x + Math.cos(angle) * far, y + Math.sin(angle) * far + size * 0.28 * when * when] as const;
  };
  ctx.lineCap = "round";
  for (let n = 0; n < count; n += 1) {
    const ring = n % 3;
    const angle = (n / count) * Math.PI * 2 * 3 + noise(n + seed) * 0.12;
    const reach = size * (dud ? 0.5 * noise(n + seed + 5) : [1, 0.72, 0.4][ring] * (0.92 + noise(n + seed + 5) * 0.16));
    const [x1, y1] = at(reach, angle, t);
    const [x0, y0] = at(reach, angle, Math.max(0, t - 0.09));
    const blink = t > 1 ? (noise(n + Math.floor(age / 60)) > 0.4 ? 1 : 0.2) : 1;
    ctx.globalAlpha = fade * blink;
    ctx.strokeStyle = dud ? "oklch(0.7 0.13 50)" : COLORS[(main + ring) % COLORS.length];
    ctx.lineWidth = Math.max(1, size * 0.014 * (0.5 + fade));
    ctx.beginPath();
    ctx.moveTo(x0, y0);
    ctx.lineTo(x1, y1);
    ctx.stroke();
  }
  ctx.globalAlpha = 1;
}
