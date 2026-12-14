/**
 * Science engines (17R): pure functions, each tested against a known result (src/tests/labs-science.test.ts).
 * Where a formula has no closed form (air resistance, large swings, the exact pH), the equation is solved in small
 * steps here, never looked up or guessed.
 */

// ---------------------------------------------------------------- motion
/** Flight with air resistance k·v² (k in 1/m), by fourth order Runge-Kutta. Returns the path and where it lands. */
export function flight(u: number, angle: number, h: number, g: number, k: number): { path: [number, number][]; range: number; time: number } {
  const a = (angle * Math.PI) / 180;
  let s = [0, h, u * Math.cos(a), u * Math.sin(a)];
  const slope = ([, , vx, vy]: number[]) => { const v = Math.hypot(vx, vy); return [vx, vy, -k * v * vx, -g - k * v * vy]; };
  const add = (p: number[], q: number[], f: number) => p.map((x, i) => x + q[i] * f);
  const dt = Math.max(1e-4, (2 * u * Math.sin(a) + Math.sqrt(2 * g * h) + 1e-3) / g / 800);
  const path: [number, number][] = [[0, h]];
  let time = 0;
  for (let i = 0; i < 20000; i += 1) {
    const k1 = slope(s);
    const k2 = slope(add(s, k1, dt / 2));
    const k3 = slope(add(s, k2, dt / 2));
    const k4 = slope(add(s, k3, dt));
    const next = s.map((x, j) => x + (dt / 6) * (k1[j] + 2 * k2[j] + 2 * k3[j] + k4[j]));
    if (next[1] <= 0 && next[3] < 0) {
      const f = s[1] / (s[1] - next[1]); // the last small step ends on the ground
      const range = s[0] + (next[0] - s[0]) * f;
      path.push([range, 0]);
      return { path, range, time: time + dt * f };
    }
    s = next;
    time += dt;
    if (i % 8 === 0) path.push([s[0], s[1]]);
  }
  return { path, range: s[0], time };
}

/** The exact period of a pendulum for any swing below 180 degrees, by the arithmetic-geometric mean. */
export function pendulumPeriod(L: number, g: number, degrees: number): number {
  let a = 1;
  let b = Math.cos((degrees * Math.PI) / 360);
  while (Math.abs(a - b) > 1e-15) [a, b] = [(a + b) / 2, Math.sqrt(a * b)];
  return (2 * Math.PI * Math.sqrt(L / g)) / a;
}

/** The swing itself: angle in degrees against time, from θ'' = -(g/L) sin θ - c θ'. */
export function swing(L: number, g: number, degrees: number, damping: number, until: number, points = 240): [number, number][] {
  let th = (degrees * Math.PI) / 180;
  let w = 0;
  const inner = 8;
  const dt = until / points / inner;
  const acc = (t: number, v: number) => -(g / L) * Math.sin(t) - damping * v;
  const out: [number, number][] = [[0, degrees]];
  for (let i = 1; i <= points; i += 1) {
    for (let j = 0; j < inner; j += 1) {
      const [a1, b1] = [w, acc(th, w)];
      const [a2, b2] = [w + (b1 * dt) / 2, acc(th + (a1 * dt) / 2, w + (b1 * dt) / 2)];
      const [a3, b3] = [w + (b2 * dt) / 2, acc(th + (a2 * dt) / 2, w + (b2 * dt) / 2)];
      const [a4, b4] = [w + b3 * dt, acc(th + a3 * dt, w + b3 * dt)];
      th += (dt / 6) * (a1 + 2 * a2 + 2 * a3 + a4);
      w += (dt / 6) * (b1 + 2 * b2 + 2 * b3 + b4);
    }
    out.push([(i * until) / points, (th * 180) / Math.PI]);
  }
  return out;
}

// ---------------------------------------------------------------- acids and bases
/** Exact pH of an acid (ca mol/L, va mL) with vb mL of strong base cb added, from the charge balance.
 *  ka = null means a strong acid. 25 °C (Kw = 1e-14), activities taken as concentrations. */
export function exactPH(ca: number, va: number, cb: number, vb: number, ka: number | null): number {
  const total = va + vb;
  const acid = (ca * va) / total;
  const sodium = (cb * vb) / total;
  const charge = (pH: number) => {
    const h = 10 ** -pH;
    return sodium + h - 1e-14 / h - (ka === null ? acid : (acid * ka) / (ka + h)); // falls as pH rises
  };
  let lo = -2;
  let hi = 16;
  for (let i = 0; i < 100; i += 1) {
    const mid = (lo + hi) / 2;
    if (charge(mid) > 0) lo = mid; else hi = mid;
  }
  return (lo + hi) / 2;
}

// ---------------------------------------------------------------- chance
/** Share of `trials` runs that gave each count 0..n, with a seeded generator. */
export function simulateBinomial(n: number, p: number, trials: number, rand: () => number): number[] {
  const count = new Array<number>(n + 1).fill(0);
  for (let i = 0; i < trials; i += 1) {
    let hits = 0;
    for (let j = 0; j < n; j += 1) if (rand() < p) hits += 1;
    count[hits] += 1;
  }
  return count.map((c) => c / trials);
}
