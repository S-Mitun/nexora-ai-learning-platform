/** The Mistake Library, subnetting: every kind of wrong answer is caught by exactly the right rule, no right answer is flagged. */
import { describe, expect, it } from 'vitest';
import cases from '../features/labs/engine/subnetCases.json';
import { distinct, intBetween, pick, rng, type Rand } from '../features/labs/engine/rng';
import { LEVELS } from '../features/labs/engine/spec';
import { broadcastOf, isNetworkAddress, networkOf, overlaps, showAddress, showNetwork, smallestPrefix, splitBlock, total, usable, type Net } from '../features/labs/engine/subnet';
import { addressOf, blockOf, drawTask, FIRST_PROOF, keyOf, levelOf, netOf, readPrefix, readTyped, TRY_TASK, type RangeTask, type SplitTask, type SubnetAnswer, type SubnetTask } from '../features/labs/engine/subnetTasks';
import { MISTAKE_LABS, MISTAKE_RULES, mistakeLabFor } from '../features/labs/mistakes';
import { judgeSubnet, noteText, runSubnet, solveSubnet, SUBNET_RULES } from '../features/labs/mistakes/subnet';

const rand = rng(63);
const many = <T>(n: number, make: (r: Rand) => T | null) => {
  const out: T[] = [];
  for (let tries = 0; out.length < n && tries < n * 200; tries += 1) { const x = make(rand); if (x !== null) out.push(x); }
  expect(out).toHaveLength(n);
  return out;
};
type Case = [SubnetTask, SubnetAnswer];
/** The verdict in one word: right, a rule, a note, or no name. Also: the run and the words must fit the verdict. */
function verdict([task, answer]: Case): string {
  const v = judgeSubnet(task, answer);
  const fitting = SUBNET_RULES.filter((r) => r.detect(task, answer));
  expect(fitting.map((r) => r.id)).toEqual(v.mistakes);
  const run = runSubnet(task, answer);
  for (const r of fitting) {
    expect(r.run(task, answer).some((l) => l.ok === false)).toBe(true); // the student's own answer is seen failing
    expect(Object.values(r.text(task, answer).vars).every((x) => x !== undefined && !Number.isNaN(x))).toBe(true);
  }
  expect(run.some((l) => l.ok === false)).toBe(!v.correct && v.note !== 'larger');
  if (v.note) noteText(task, answer, v.note);
  return v.correct ? 'right' : [...v.mistakes, ...(v.note ? [v.note] : [])].join('+') || 'no name';
}
const all = (found: Case[], want: string) => expect(found.map((c) => [JSON.stringify(c), verdict(c)]).filter(([, got]) => got !== want).slice(0, 3)).toEqual([]);

const splitTask = (r: Rand) => (r() < 0.5 ? drawTask('difficult', r) : drawTask('advanced', r));
const asSplit = (r: Rand): SplitTask | null => { const t = splitTask(r); return t.kind === 'split' ? t : null; };
const asRange = (r: Rand) => drawTask('moderate', r) as RangeTask;
const withNet = (task: SplitTask, i: number, net: Net): Case => [task, { networks: keyOf(task).networks!.map((n, j) => (j === i ? showNetwork(net) : n)) }];
const sized = (r: Rand) => { const prefix = intBetween(16, 29, r); return { prefix, size: total(prefix), network: showAddress(networkOf(intBetween(0, 2 ** 32 - 1, r), 16)) }; };

describe('marking agrees with Python ipaddress', () => {
  it('every truth case', () => {
    const rows = cases.mark as unknown as [SubnetTask, SubnetAnswer, boolean, string | null, string | null][];
    const wrong = rows.filter(([t, a, correct, mistake, note]) => { const v = judgeSubnet(t, a); return v.correct !== correct || (v.mistakes[0] ?? null) !== mistake || v.note !== note; });
    expect(wrong.slice(0, 5)).toEqual([]);
    expect(rows.length).toBeGreaterThan(800);
  });
});

describe('right answers are never flagged', () => {
  it('the key of every question', () => {
    for (const level of LEVELS) {
      all(many(300, (r) => { const t = drawTask(level, r); return [t, keyOf(t)] as Case; }), 'right');
      for (const t of many(50, (r) => drawTask(level, r))) expect(levelOf(t)).toBe(level);
    }
  });
  it('any other plan without mistakes and with the smallest sizes', () => {
    all(many(300, (r) => {
      const task = asSplit(r);
      if (!task) return null;
      const block = blockOf(task);
      const nets: Net[] = [];
      for (const i of distinct(task.hosts.length, 0, task.hosts.length - 1, r)) { // any order, any free place
        const prefix = smallestPrefix(task.hosts[i])!;
        const free = Array.from({ length: total(block.prefix) / total(prefix) }, (_, k) => ({ address: block.address + k * total(prefix), prefix })).filter((n) => !nets.some((m) => m && overlaps(n, m)));
        if (!free.length) return null;
        nets[i] = pick(free, r);
      }
      return [task, { networks: nets.map(showNetwork) }] as Case;
    }), 'right');
  });
});

describe('every kind of wrong answer is caught by exactly the right rule', () => {
  it('reserved: the two reserved addresses were forgotten', () => {
    all(many(300, (r) => { const s = sized(r); return [{ kind: 'size', network: s.network, hosts: s.size - intBetween(0, 1, r) }, { prefix: s.prefix }] as Case; }), 'reserved');
    all(many(300, (r) => {
      const task = asSplit(r);
      const i = task ? task.hosts.findIndex((h) => h > 2 && total(smallestPrefix(h)! + 1) >= h) : -1;
      return i < 0 ? null : withNet(task!, i, { address: netOf(keyOf(task!).networks![i]).address, prefix: smallestPrefix(task!.hosts[i])! + 1 });
    }), 'reserved');
    all(many(200, (r) => {
      const task = asRange(r);
      const key = keyOf(task);
      return [task, { ...key, ...pick([{ first: key.network }, { last: key.broadcast }, { first: key.network, last: key.broadcast }], r) }] as Case;
    }), 'reserved');
  });
  it('too_small: fewer addresses than computers', () => {
    all(many(300, (r) => { const s = sized(r); return [{ kind: 'size', network: s.network, hosts: intBetween(s.size + 1, s.size * 5, r) }, { prefix: s.prefix }] as Case; }), 'too_small');
    all(many(300, (r) => {
      const task = asSplit(r);
      const i = task ? task.hosts.findIndex((h) => h > 4) : -1;
      const prefix = task && i >= 0 ? intBetween(smallestPrefix(task.hosts[i])! + 1, 30, r) : 0;
      return i < 0 || prefix > 30 || total(prefix) >= task!.hosts[i] ? null : withNet(task!, i, { address: netOf(keyOf(task!).networks![i]).address, prefix });
    }), 'too_small');
  });
  it('overlap: two networks of the student share addresses', () => {
    all(many(300, (r) => {
      const task = asSplit(r);
      if (!task) return null;
      const nets = keyOf(task).networks!.map(netOf);
      const [i, j] = distinct(2, 0, nets.length - 1, r);
      const address = networkOf(intBetween(nets[j].address, broadcastOf(nets[j].address, nets[j].prefix), r), nets[i].prefix);
      return withNet(task, i, { address, prefix: nets[i].prefix });
    }), 'overlap');
  });
  it('an address that is not aligned is told apart, and is none of the three', () => {
    all(many(300, (r) => {
      const task = asSplit(r);
      if (!task) return null;
      const i = intBetween(0, task.hosts.length - 1, r);
      const net = netOf(keyOf(task).networks![i]);
      return withNet(task, i, { address: net.address + intBetween(1, total(net.prefix) - 1, r), prefix: net.prefix });
    }), 'not_aligned');
    all(many(200, (r) => { const task = asRange(r); return [task, { ...keyOf(task), network: task.address }] as Case; }), 'not_aligned');
  });
  it('an answer that works but is larger than needed is told apart', () => {
    all(many(300, (r) => { const s = sized(r); return [{ kind: 'size', network: s.network, hosts: intBetween(1, s.size / 2 - 2, r) }, { prefix: s.prefix }] as Case; }), 'larger');
    all(many(200, (r) => {
      const task = asSplit(r);
      if (!task) return null;
      const i = intBetween(0, task.hosts.length - 1, r);
      const bigger = splitBlock(blockOf(task), task.hosts.map((h, j) => (j === i ? usable(smallestPrefix(h)! - 1) : h)));
      return bigger ? [task, { networks: bigger.map(showNetwork) }] as Case : null;
    }), 'larger');
  });
  it('what no rule fits stays without a name', () => {
    all(many(200, (r) => { // right size and aligned, but outside the block
      const task = asSplit(r);
      if (!task) return null;
      const i = intBetween(0, task.hosts.length - 1, r);
      const net = netOf(keyOf(task).networks![i]);
      return withNet(task, i, { address: net.address + total(task.prefix), prefix: net.prefix });
    }), 'no name');
    all(many(200, (r) => { // a neighbour network, or one address off
      const task = asRange(r);
      const key = keyOf(task);
      const far = { kind: 'range', prefix: task.prefix, address: showAddress(addressOf(task.address) + total(task.prefix)) } as RangeTask;
      const off = (text: string, by: number) => showAddress(addressOf(text) + by);
      return [task, pick([keyOf(far), { ...key, first: off(key.first!, 1) }, { ...key, last: off(key.last!, -1) }, { ...key, broadcast: key.last }], r)] as Case;
    }), 'no name');
    all(many(200, (r) => {
      const task = drawTask('advanced', r);
      if (task.kind !== 'find_overlap') return null;
      const pair = distinct(2, 0, 3, r).sort((a, b) => a - b);
      return String(pair) === String(keyOf(task).pair) ? null : [task, { pair }] as Case;
    }), 'no name');
  });
  it('two mistakes at once are both named, in the order of the library', () => {
    const task: SplitTask = { kind: 'split', network: '192.168.10.0', prefix: 24, hosts: [63, 25, 10] };
    expect(judgeSubnet(task, { networks: ['192.168.10.0/26', '192.168.10.32/28', '192.168.10.96/28'] })).toEqual({ correct: false, mistakes: ['reserved', 'too_small', 'overlap'], note: null });
  });
});

describe('the run shows what really happens', () => {
  const said = (task: SubnetTask, answer: SubnetAnswer) => runSubnet(task, answer).map((l) => `${l.ok} ${l.say} ${Object.values(l.vars).join(' ')}`.trim());
  it('63 computers in a /26: computer 63 gets the broadcast address', () => {
    expect(said(TRY_TASK, { prefix: 26 })).toEqual([
      'null net 192.168.10.0/26 192.168.10.0 192.168.10.63 64', 'true some 1 59 192.168.10.1 192.168.10.59',
      'true one 60 192.168.10.60', 'true one 61 192.168.10.61', 'true one 62 192.168.10.62', 'false broadcast 63 192.168.10.63']);
  });
  it('63 computers in a /25 all connect, in a /27 half are left outside', () => {
    expect(said(TRY_TASK, { prefix: 25 }).at(-1)).toBe('true all 63 63');
    expect(said(TRY_TASK, { prefix: 27 }).slice(-2)).toEqual(['false broadcast 31 192.168.10.31', 'false outside 63 32 63']);
  });
  it('an overlap names the address that two computers would get', () => {
    expect(said(FIRST_PROOF, { networks: ['192.168.10.0/26', '192.168.10.32/27', '192.168.10.96/28'] }).slice(-2)).toEqual([
      'false shared 192.168.10.0/26 192.168.10.32/27 192.168.10.32 192.168.10.63', 'false twice 33 192.168.10.0/26 1 192.168.10.32/27 192.168.10.33']);
  });
  it('a network that is not aligned says where networks of that size start', () => {
    expect(said(FIRST_PROOF, { networks: ['192.168.10.0/26', '192.168.10.50/27', '192.168.10.96/28'] })[2]).toBe('false not_aligned 192.168.10.50 27 32 192.168.10.32 192.168.10.64');
  });
  it('the worked solution ends at the key', () => {
    expect(solveSubnet(FIRST_PROOF).slice(1).map((l) => l.vars.net)).toEqual(['192.168.10.0/26', '192.168.10.64/27', '192.168.10.96/28']);
    expect(solveSubnet(TRY_TASK)[0].vars).toMatchObject({ hosts: 63, need: 65, total: 128, prefix: 25 });
    for (const level of LEVELS) for (const t of many(40, (r) => drawTask(level, r))) expect(solveSubnet(t).length).toBeGreaterThan(0);
  });
});

describe('new questions', () => {
  it('are fair: they fit, have one answer to find, and change with the seed', () => {
    for (const t of many(300, (r) => drawTask('moderate', r) as RangeTask)) expect(Object.values(keyOf(t))).not.toContain(t.address);
    for (const t of many(300, (r) => drawTask('difficult', r) as SplitTask)) { expect(t.hosts).toHaveLength(3); expect(isNetworkAddress(addressOf(t.network), t.prefix)).toBe(true); }
    const hard = many(400, (r) => drawTask('advanced', r));
    expect(new Set(hard.map((t) => t.kind))).toEqual(new Set(['split', 'find_overlap']));
    for (const t of hard) if (t.kind === 'split') { expect([4, 5]).toContain(t.hosts.length); expect(t.hosts).toContain(2); }
    for (const level of LEVELS) expect(new Set(Array.from({ length: 50 }, (_, s) => JSON.stringify(drawTask(level, rng(s))))).size).toBeGreaterThan(40);
  });
});

describe('reading what the student typed', () => {
  it('prefixes from /8 to /30, with /31 and /32 named as special', () => {
    expect(['26', '/26', ' /8 ', '30', '7', '31', '/32', '33', '', '2 6', '-26', '26.0'].map(readPrefix)).toEqual([26, 26, 8, 30, null, 'special', 'special', null, null, null, null, null]);
  });
  it('says which field cannot be read and corrects nothing', () => {
    expect(readTyped(FIRST_PROOF, [' 192.168.10.0/26', '192.168.10.64', '192.168.10.96/31'])).toEqual({ answer: null, bad: { 1: 'network', 2: 'special' } });
    expect(readTyped(FIRST_PROOF, [' 192.168.10.0/26', '192.168.10.64/27 ', '192.168.10.96/28']).answer).toEqual(keyOf(FIRST_PROOF));
    expect(readTyped({ kind: 'range', address: '10.0.0.9', prefix: 28 }, ['10.0.0.0', '10.0.0.15', '10.0.0.1', '10.0.0.014']).bad).toEqual({ 3: 'address' });
    expect(readTyped({ kind: 'find_overlap', networks: [] }, [], [2]).bad).toEqual({ 0: 'pair' });
    expect(readTyped({ kind: 'find_overlap', networks: [] }, [], [2, 0]).answer).toEqual({ pair: [0, 2] });
  });
});

describe('topics', () => {
  it('the library lists its labs and finds the one for a topic', () => {
    expect(MISTAKE_LABS).toEqual(['subnet']);
    expect(MISTAKE_RULES.map((r) => r.id)).toEqual(['reserved', 'too_small', 'overlap']);
    for (const title of ['Subnetting', 'IPv4 and IPv6 addressing', 'IP address planning and subnetting for an organization',
      'Case Study: IP address planning and subnetting for an organization', 'CIDR and VLSM', 'IPv4 Addressing, Subnet Masks']) expect(mistakeLabFor(title)).toBe('subnet');
    for (const title of ['Addressing concepts', 'Sorting', 'Addressing modes', 'IPv6 header format', 'IPv6 subnetting', 'Network layer', 'Broadcast routing', 'MAC addresses', '']) expect(mistakeLabFor(title)).toBeNull();
  });
});
