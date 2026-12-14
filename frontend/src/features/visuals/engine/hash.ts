/** A hash table filling up: what happens when two keys want the same place. */
import { FROM_MODERATE, type Frame } from './frames';

export interface HashState { slots: number[][]; now: number | null; key: number | null; hit: 'free' | 'busy' | 'found' | null }
export const HASH_EXAMPLES = ['chaining', 'probing'] as const;
export type HashExample = (typeof HASH_EXAMPLES)[number];
export const KEYS = [15, 11, 22, 8, 20, 27];
export const SIZE = 7;

export function hashTable(example: HashExample, keys = KEYS, size = SIZE, find = keys[3]): Frame<HashState>[] {
  const slots: number[][] = Array.from({ length: size }, () => []);
  const frames: Frame<HashState>[] = [];
  const add = (key: string, values: Record<string, string | number>, s: Partial<HashState> = {}, more: Partial<Frame<HashState>> = {}) =>
    frames.push({ say: { key, values }, ...more, state: { slots: slots.map((x) => [...x]), now: null, key: null, hit: null, ...s },
      facts: [['table', slots.map((x, i) => `${i}: ${x.join(', ') || '·'}`).join(' | ')]] });
  add('hash_start', { size });
  let jumps = 0;
  for (const k of keys) {
    const home = k % size;
    const work = `${k} mod ${size} = ${home}`;
    const busy = slots[home].length > 0;
    add('hash_home', { k, s: home }, { now: home, key: k, hit: busy ? 'busy' : 'free' }, { work });
    if (example === 'chaining') {
      const shares = [...slots[home]];
      slots[home].push(k);
      if (busy) { jumps += 1; add('hash_chain', { k, s: home, list: shares.join(', ') }, { now: home, key: k, hit: 'found' }); } else add('hash_put', { k, s: home }, { now: home, key: k, hit: 'found' }, { lv: FROM_MODERATE });
      continue;
    }
    let at = home;
    while (slots[at].length) {
      const next = (at + 1) % size;
      jumps += 1;
      add('hash_next', { s: at, next }, { now: next, key: k, hit: slots[next].length ? 'busy' : 'free' }, { lv: FROM_MODERATE, work: `(${at} + 1) mod ${size} = ${next}` });
      at = next;
    }
    slots[at].push(k);
    add(busy ? 'hash_moved' : 'hash_put', { k, s: at, home }, { now: at, key: k, hit: 'found' }, { lv: busy ? undefined : FROM_MODERATE });
  }
  add('hash_full', { n: keys.length, size, c: jumps }, {}, { work: `${keys.length} / ${size} = ${(keys.length / size).toFixed(2)}` });
  // looking a key up walks the same way
  let at = find % size;
  let looks = 1;
  add('hash_find', { k: find, s: at }, { now: at, key: find, hit: slots[at].includes(find) ? 'found' : 'busy' }, { lv: FROM_MODERATE, work: `${find} mod ${size} = ${at}` });
  if (example === 'chaining') looks = slots[at].indexOf(find) + 1;
  else while (!slots[at].includes(find)) {
    at = (at + 1) % size;
    looks += 1;
    if (!slots[at].includes(find)) add('hash_look', { k: find, s: at }, { now: at, key: find, hit: 'busy' }, { lv: FROM_MODERATE });
  }
  add('hash_found', { k: find, s: at, n: looks }, { now: at, key: find, hit: 'found' });
  return frames;
}
