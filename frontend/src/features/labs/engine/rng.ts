/** Random numbers with a seed that is shown to the student: the same seed always gives the same numbers. */
export type Rand = () => number;

/** mulberry32: a small well-known generator, uniform on [0, 1). */
export function rng(seed: number): Rand {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export const intBetween = (lo: number, hi: number, rand: Rand) => lo + Math.floor(rand() * (hi - lo + 1));
export const pick = <T>(list: readonly T[], rand: Rand): T => list[Math.floor(rand() * list.length)];

/** Normal distribution by the Box-Muller method. */
export function normal(rand: Rand, mean = 0, sd = 1): number {
  const u = 1 - rand();
  return mean + sd * Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * rand());
}

/** A seed for "new numbers": 1 to 9999, short enough to write down. */
export const newSeed = () => 1 + Math.floor(Math.random() * 9999);

/** Distinct whole numbers in a range, in random order. */
export function distinct(count: number, lo: number, hi: number, rand: Rand): number[] {
  const seen = new Set<number>();
  while (seen.size < Math.min(count, hi - lo + 1)) seen.add(intBetween(lo, hi, rand));
  return [...seen];
}

/** "3, 5 8" to numbers, or null when there are too few, too many or something is not a number. */
export function readNumbers(text: string, min: number, max: number, whole = false): number[] | null {
  const parts = text.split(/[\s,;]+/).filter(Boolean);
  const list = parts.map(Number);
  if (list.length < min || list.length > max || list.some((x) => !Number.isFinite(x) || Math.abs(x) > 1e6 || (whole && !Number.isInteger(x)))) return null;
  return list;
}
