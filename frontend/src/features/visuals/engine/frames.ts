/**
 * What every visual is made of (18R): a list of frames. A frame is one complete picture (a snapshot, so any frame can be
 * drawn on its own), one sentence that says what happens in it, and short facts that say the same as the picture in words
 * for a screen reader. Frames are computed by our own engines: nothing here comes from the AI.
 */
import { LEVELS, type Level } from '../../labs/engine/spec';

export type Words = Record<string, string | number>;
export interface Say { key: string; values?: Words }
export interface Frame<S = unknown> {
  say: Say;
  state: S;
  /** Names of things on the picture and their values: [key under visuals.f, text]. Read out and shown under the picture. */
  facts?: [string, string][];
  /** The arithmetic of this step, shown at Difficult and Advanced. */
  work?: string;
  /** Lowest and highest level (0 easy to 3 advanced) that shows this frame. Default: every level. */
  lv?: [number, number];
  /** An in-between picture of a movement: left out when the student asked for less motion, and not in the list of steps. */
  tween?: boolean;
}

export const rank = (level: Level): number => LEVELS.indexOf(level);

/** Easy shows the main moments, Moderate the standard steps, Difficult and Advanced every step. */
export function forLevel<S>(frames: Frame<S>[], level: Level, stillOnly = false): Frame<S>[] {
  const n = rank(level);
  return frames.filter((f) => (!f.lv || (n >= f.lv[0] && n <= f.lv[1])) && !(stillOnly && f.tween));
}

export const EASY: [number, number] = [0, 0];
export const FROM_MODERATE: [number, number] = [1, 3];
export const FROM_DIFFICULT: [number, number] = [2, 3];

/** A number for a caption: at most `digits` decimals, a real minus sign never needed, no trailing zeros. */
export const short = (x: number, digits = 2): string => {
  const v = Number(x.toFixed(digits));
  return String(Object.is(v, -0) ? 0 : v);
};

/** Random numbers that are the same every time for the same seed (mulberry32). */
export function rng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
