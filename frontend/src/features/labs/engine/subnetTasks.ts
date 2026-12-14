/** Subnetting questions: the four kinds, their keys (always from the engine), and reading what the student typed. */
import { distinct, intBetween, pick, type Rand } from './rng';
import { broadcastOf, firstUsable, isNetworkAddress, lastUsable, networkOf, overlaps, readAddress, readNetwork, showAddress, showNetwork, smallestPrefix, splitBlock, isPrefix, total, type Net } from './subnet';
import type { Level } from './spec';

export interface SizeTask { kind: 'size'; network: string; hosts: number }
export interface RangeTask { kind: 'range'; address: string; prefix: number }
export interface SplitTask { kind: 'split'; network: string; prefix: number; hosts: number[] }
export interface OverlapTask { kind: 'find_overlap'; networks: string[] }
export type SubnetTask = SizeTask | RangeTask | SplitTask | OverlapTask;
export const FIELDS = ['network', 'broadcast', 'first', 'last'] as const;
export type Field = (typeof FIELDS)[number];
/** One shape for all kinds: only the part that belongs to the question is filled. The server reads the same shape. */
export interface SubnetAnswer { prefix?: number; networks?: string[]; pair?: number[]; network?: string; broadcast?: string; first?: string; last?: string }

/** Step 1 of the lab, and the first question of step 5: the same for everyone. */
export const TRY_TASK: SizeTask = { kind: 'size', network: '192.168.10.0', hosts: 63 };
export const FIRST_PROOF: SplitTask = { kind: 'split', network: '192.168.10.0', prefix: 24, hosts: [50, 25, 10] };

export const addressOf = (text: string): number => {
  const n = readAddress(text);
  if (n === null) throw new RangeError(`not an address: ${text}`);
  return n;
};
export const netOf = (text: string): Net => {
  const n = readNetwork(text);
  if (!n) throw new RangeError(`not a network: ${text}`);
  return n;
};
export const blockOf = (task: SplitTask): Net => ({ address: addressOf(task.network), prefix: task.prefix });

/** The level belongs to the question (the server works it out the same way). */
export function levelOf(task: SubnetTask): Level {
  if (task.kind === 'split') return task.hosts.length === 3 ? 'difficult' : 'advanced';
  return task.kind === 'size' ? 'easy' : task.kind === 'range' ? 'moderate' : 'advanced';
}

/** The right answer. For a split it is the usual plan, largest first; other plans can be right too. */
export function keyOf(task: SubnetTask): SubnetAnswer {
  if (task.kind === 'size') return { prefix: smallestPrefix(task.hosts)! };
  if (task.kind === 'range') {
    const a = addressOf(task.address);
    const [network, broadcast, first, last] = [networkOf, broadcastOf, firstUsable, lastUsable].map((f) => showAddress(f(a, task.prefix)));
    return { network, broadcast, first, last };
  }
  if (task.kind === 'split') return { networks: splitBlock(blockOf(task), task.hosts)!.map(showNetwork) };
  return { pair: overlapping(task.networks.map(netOf))[0] };
}

/** Pairs of networks that share addresses. One that does not start at a network address is another mistake: left out. */
export function overlapping(nets: Net[]): [number, number][] {
  const good = nets.map((n) => isNetworkAddress(n.address, n.prefix));
  return nets.flatMap((a, i) => nets.flatMap((b, j) => (j > i && good[i] && good[j] && overlaps(a, b) ? [[i, j] as [number, number]] : [])));
}

// ---------------------------------------------------------------- new questions
/** Computers for a network of this size. Half of the time the count that tempts you to forget the two reserved addresses. */
const crowd = (prefix: number, rand: Rand) => (rand() < 0.5 ? total(prefix) - intBetween(0, 1, rand) : intBetween(total(prefix) / 2 + 1, total(prefix) - 2, rand));
const home = (rand: Rand) => `192.168.${intBetween(1, 250, rand)}.0`;

function drawSplit(count: number, link: boolean, rand: Rand): SplitTask {
  for (;;) {
    const prefix = pick([24, 24, 24, 25], rand);
    const hosts = Array.from({ length: link ? count - 1 : count }, () => crowd(intBetween(prefix + 1, 29, rand), rand));
    if (link) hosts.splice(intBetween(0, hosts.length, rand), 0, 2); // a line between two routers needs two addresses
    const task: SplitTask = { kind: 'split', network: home(rand), prefix, hosts };
    if (new Set(hosts).size === count && splitBlock(blockOf(task), hosts)) return task;
  }
}

function drawOverlap(rand: Rand): OverlapTask {
  for (;;) {
    const start = addressOf(home(rand));
    const nets = distinct(4, 0, 15, rand).map((slot) => {
      const prefix = intBetween(26, 29, rand);
      return { address: networkOf(start + slot * 16, prefix), prefix };
    });
    if (overlapping(nets).length === 1 && new Set(nets.map(showNetwork)).size === 4) return { kind: 'find_overlap', networks: nets.map(showNetwork) };
  }
}

export function drawTask(level: Level, rand: Rand): SubnetTask {
  if (level === 'easy') return { kind: 'size', network: home(rand), hosts: crowd(intBetween(25, 29, rand), rand) };
  if (level === 'moderate') {
    const prefix = rand() < 0.75 ? intBetween(25, 29, rand) : intBetween(20, 23, rand);
    const inside = addressOf(`172.${intBetween(16, 31, rand)}.${intBetween(0, 255, rand)}.0`) + intBetween(0, 255, rand);
    const network = networkOf(inside, prefix);
    return { kind: 'range', address: showAddress(network + intBetween(2, total(prefix) - 3, rand)), prefix };
  }
  if (level === 'difficult') return drawSplit(3, false, rand);
  return rand() < 0.5 ? drawSplit(intBetween(4, 5, rand), true, rand) : drawOverlap(rand);
}

// ---------------------------------------------------------------- what the student typed
/** "/26" or "26", from /8 to /30. "special" for /31 and /32, which this lab does not cover. */
export function readPrefix(text: string): number | 'special' | null {
  const m = /^\/?([0-9]{1,2})$/.exec(text.trim());
  if (!m) return null;
  const p = Number(m[1]);
  return p === 31 || p === 32 ? 'special' : isPrefix(p) ? p : null;
}

export type Bad = 'prefix' | 'address' | 'network' | 'special' | 'pair';
export interface Typed { answer: SubnetAnswer | null; bad: Record<number, Bad> }

/** The typed fields as an answer, or which fields cannot be read. Nothing is corrected or guessed. */
export function readTyped(task: SubnetTask, fields: string[], picked: number[] = []): Typed {
  const bad: Typed['bad'] = {};
  if (task.kind === 'size') {
    const p = readPrefix(fields[0] ?? '');
    return typeof p === 'number' ? { answer: { prefix: p }, bad } : { answer: null, bad: { 0: p ?? 'prefix' } };
  }
  if (task.kind === 'find_overlap') return picked.length === 2 ? { answer: { pair: [...picked].sort((a, b) => a - b) }, bad } : { answer: null, bad: { 0: 'pair' } };
  const count = task.kind === 'range' ? FIELDS.length : task.hosts.length;
  const texts = Array.from({ length: count }, (_, i) => (fields[i] ?? '').trim());
  texts.forEach((text, i) => {
    if (task.kind === 'range') { if (readAddress(text) === null) bad[i] = 'address'; }
    else if (!readNetwork(text)) bad[i] = /\/(31|32)$/.test(text) ? 'special' : 'network';
  });
  if (Object.keys(bad).length) return { answer: null, bad };
  return { answer: task.kind === 'range' ? Object.fromEntries(FIELDS.map((f, i) => [f, texts[i]])) : { networks: texts }, bad };
}
