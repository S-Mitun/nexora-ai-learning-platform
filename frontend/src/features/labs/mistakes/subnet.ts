/** Subnetting in the Mistake Library: run any answer honestly, then name the mistake if a rule fits. */
import { broadcastOf, contains, firstUsable, giveOut, isNetworkAddress, largestFirst, lastUsable, networkOf, shared, showAddress, showNetwork, smallestPrefix, total, usable, type Net } from '../engine/subnet';
import { addressOf, blockOf, FIELDS, keyOf, netOf, overlapping, type Field, type RangeTask, type SplitTask, type SubnetAnswer, type SubnetTask } from '../engine/subnetTasks';
import { matching, type Line, type MistakeRule, type Named } from './types';

export type SubnetMistake = 'reserved' | 'too_small' | 'overlap';
/** Not mistakes of the library, but told apart: a network address that is not aligned, and a working answer that wastes room. */
export type SubnetNote = 'not_aligned' | 'larger';
export interface SubnetVerdict { correct: boolean; mistakes: SubnetMistake[]; note: SubnetNote | null }

const line = (ok: boolean | null, say: string, vars: Line['vars'] = {}): Line => ({ ok, say, vars });
const span = (n: Net) => ({ net: showNetwork(n), from: showAddress(networkOf(n.address, n.prefix)), to: showAddress(broadcastOf(n.address, n.prefix)) });
const aligned = (n: Net) => isNetworkAddress(n.address, n.prefix);
const inside = (n: Net, block: Net) => n.prefix >= block.prefix && contains(block.address, block.prefix, n.address);

/** The groups of computers of an answer, each with the network the student gave it. */
function groups(task: SubnetTask, answer: SubnetAnswer): { hosts: number; net: Net }[] {
  if (task.kind === 'size') return [{ hosts: task.hosts, net: { address: networkOf(addressOf(task.network), answer.prefix!), prefix: answer.prefix! } }];
  return task.kind === 'split' ? task.hosts.map((hosts, i) => ({ hosts, net: netOf(answer.networks![i]) })) : [];
}

// ---------------------------------------------------------------- running an answer
export const LAST_SHOWN = 3; // the boring computers are one line; the last few get their own

/** Computers of one group, from the first to the last one that matters. */
function crowdLines(net: Net, hosts: number): Line[] {
  const g = giveOut(net.address, net.prefix, hosts);
  const at = (n: number) => showAddress(net.address + n);
  const plain = g.connected > LAST_SHOWN + 1 ? g.connected - LAST_SHOWN : 0;
  const out: Line[] = [];
  if (plain) out.push(line(true, 'some', { a: 1, b: plain, from: at(1), to: at(plain) }));
  for (let n = plain + 1; n <= g.connected; n += 1) out.push(line(true, 'one', { n, address: at(n) }));
  if (g.computer === null) return [...out, line(true, 'all', { n: hosts, left: usable(net.prefix) - hosts })];
  out.push(line(false, 'broadcast', { n: g.computer, address: at(g.computer) }));
  const rest = hosts - g.computer;
  if (rest) out.push(line(false, rest === 1 ? 'outside_one' : 'outside', { n: hosts, a: g.computer + 1, b: hosts }));
  return out;
}

function notAligned(n: Net): Line {
  const size = total(n.prefix);
  const before = networkOf(n.address, n.prefix);
  return line(false, 'not_aligned', { address: showAddress(n.address), prefix: n.prefix, size, before: showAddress(before), after: showAddress(before + size <= 0xffffffff ? before + size : before - size) });
}

function sharedLines(a: { hosts: number; net: Net }, b: { hosts: number; net: Net }): Line[] {
  const { from, to } = shared(a.net, b.net)!;
  const out = [line(false, 'shared', { a: showNetwork(a.net), b: showNetwork(b.net), from: showAddress(from), to: showAddress(to) })];
  // the first address that two real computers would both get
  const at = Math.max(from, a.net.address + 1, b.net.address + 1);
  const [na, nb] = [at - a.net.address, at - b.net.address];
  if (at <= to && na <= Math.min(a.hosts, usable(a.net.prefix)) && nb <= Math.min(b.hosts, usable(b.net.prefix))) out.push(line(false, 'twice', { na, a: showNetwork(a.net), nb, b: showNetwork(b.net), address: showAddress(at) }));
  return out;
}

function runSplit(task: SplitTask, answer: SubnetAnswer): Line[] {
  const all = groups(task, answer);
  const block = blockOf(task);
  const out = all.flatMap(({ hosts, net }) => {
    if (!aligned(net)) return [line(null, 'group', { n: hosts, net: showNetwork(net) }), notAligned(net)];
    const lines = giveOut(net.address, net.prefix, hosts).computer === null
      ? [line(true, 'group_all', { n: hosts, net: showNetwork(net), usable: usable(net.prefix) })]
      : [line(null, 'group', { n: hosts, net: showNetwork(net) }), ...crowdLines(net, hosts).filter((l) => l.ok === false)];
    return inside(net, block) ? lines : [...lines, line(false, 'not_inside', { net: showNetwork(net), block: showNetwork(block) })];
  });
  const pairs = overlapping(all.map((g) => g.net));
  out.push(...pairs.flatMap(([i, j]) => sharedLines(all[i], all[j])));
  if (!pairs.length && all.every((g) => aligned(g.net))) out.push(line(true, 'no_shared'));
  return out;
}

function runRange(task: RangeTask, answer: SubnetAnswer): Line[] {
  const right = keyOf(task);
  const ip = `${task.address}/${task.prefix}`;
  const said: Net = { address: addressOf(answer.network!), prefix: task.prefix };
  const other = (f: Field) => {
    if (f === 'network') return aligned(said) ? line(false, 'not_holding', { ...span(said), ip: task.address }) : notAligned(said);
    if (f === 'first' && answer.first === right.network) return line(false, 'first_taken', { address: answer.first! });
    if (f === 'last' && answer.last === right.broadcast) return line(false, 'last_taken', { address: answer.last! });
    return line(false, `${f}_wrong`, { address: answer[f]!, ip });
  };
  return FIELDS.map((f) => (answer[f] === right[f] ? line(true, `${f}_right`, { address: answer[f]!, ip }) : other(f)));
}

/** What really happens with this answer, line by line. The same for right and wrong answers. */
export function runSubnet(task: SubnetTask, answer: SubnetAnswer): Line[] {
  if (task.kind === 'size') {
    const [{ hosts, net }] = groups(task, answer);
    return [line(null, 'net', { ...span(net), total: total(net.prefix) }), ...crowdLines(net, hosts)];
  }
  if (task.kind === 'split') return runSplit(task, answer);
  if (task.kind === 'range') return runRange(task, answer);
  const [a, b] = answer.pair!.map((i) => netOf(task.networks[i]));
  const both = shared(a, b);
  return [line(null, 'span', span(a)), line(null, 'span', span(b)),
    both ? line(true, 'shared', { a: showNetwork(a), b: showNetwork(b), from: showAddress(both.from), to: showAddress(both.to) }) : line(false, 'share_none')];
}

// ---------------------------------------------------------------- the rules
type Rule = MistakeRule<SubnetTask, SubnetAnswer, SubnetMistake>;
const fails = (task: SubnetTask, answer: SubnetAnswer) => runSubnet(task, answer);
const size = (n: Net) => ({ net: showNetwork(n), total: total(n.prefix), usable: usable(n.prefix) });
/** All addresses would be enough, the usable ones are not. */
const forgot = (g: { hosts: number; net: Net }) => total(g.net.prefix) >= g.hosts && usable(g.net.prefix) < g.hosts;
const short = (g: { hosts: number; net: Net }) => total(g.net.prefix) < g.hosts;

/** Network and broadcast are right, but one of them was also given to a computer. */
function tookReserved(task: RangeTask, answer: SubnetAnswer): boolean {
  const right = keyOf(task);
  const taken: SubnetAnswer = { first: right.network, last: right.broadcast };
  const wrong = FIELDS.filter((f) => answer[f] !== right[f]);
  return wrong.length > 0 && wrong.every((f) => (f === 'first' || f === 'last') && answer[f] === taken[f]);
}

export const SUBNET_RULES: Rule[] = [
  {
    id: 'reserved', lab: 'subnet', run: fails,
    detect: (task, answer) => (task.kind === 'range' ? tookReserved(task, answer) : groups(task, answer).some(forgot)),
    text: (task, answer): Named => {
      if (task.kind === 'range') return { name: 'reserved.name', why: 'reserved.why', tip: 'reserved.tip_range', vars: size({ address: addressOf(answer.network!), prefix: task.prefix }) };
      const g = groups(task, answer).find(forgot)!;
      return { name: 'reserved.name', why: 'reserved.why', tip: 'reserved.tip', vars: { ...size(g.net), hosts: g.hosts, need: g.hosts + 2 } };
    },
  },
  {
    id: 'too_small', lab: 'subnet', run: fails,
    detect: (task, answer) => groups(task, answer).some(short),
    text: (task, answer): Named => {
      const g = groups(task, answer).find(short)!;
      return { name: 'too_small.name', why: 'too_small.why', tip: 'too_small.tip', vars: { ...size(g.net), hosts: g.hosts, need: g.hosts + 2 } };
    },
  },
  {
    id: 'overlap', lab: 'subnet', run: fails,
    detect: (task, answer) => task.kind === 'split' && overlapping(groups(task, answer).map((g) => g.net)).length > 0,
    text: (task, answer): Named => {
      const nets = groups(task, answer).map((g) => g.net);
      const [i, j] = overlapping(nets)[0];
      const both = shared(nets[i], nets[j])!;
      return { name: 'overlap.name', why: 'overlap.why', tip: 'overlap.tip', vars: { a: showNetwork(nets[i]), b: showNetwork(nets[j]), from: showAddress(both.from), to: showAddress(both.to) } };
    },
  },
];

/** Right or wrong, every rule that fits, and the two cases that are told apart. The server works it out again. */
export function judgeSubnet(task: SubnetTask, answer: SubnetAnswer): SubnetVerdict {
  const mistakes = matching(SUBNET_RULES, task, answer).map((r) => r.id);
  if (task.kind === 'range') {
    const right = keyOf(task);
    return { correct: FIELDS.every((f) => answer[f] === right[f]), mistakes, note: isNetworkAddress(addressOf(answer.network!), task.prefix) ? null : 'not_aligned' };
  }
  if (task.kind === 'find_overlap') return { correct: String(answer.pair) === String(keyOf(task).pair), mistakes, note: null };
  const all = groups(task, answer);
  if (!all.every((g) => aligned(g.net))) return { correct: false, mistakes, note: 'not_aligned' };
  const works = mistakes.length === 0 && (task.kind === 'size' || all.every((g) => inside(g.net, blockOf(task))));
  const exact = all.every((g) => g.net.prefix === smallestPrefix(g.hosts));
  return { correct: works && exact, mistakes, note: works && !exact ? 'larger' : null };
}

/** The words for a note, filled with the numbers of this answer. */
export function noteText(task: SubnetTask, answer: SubnetAnswer, note: SubnetNote): Named {
  const named = (vars: Named['vars']): Named => ({ name: `${note}.name`, why: `${note}.why`, tip: `${note}.tip`, vars });
  if (note === 'not_aligned') {
    const net = task.kind === 'range' ? { address: addressOf(answer.network!), prefix: task.prefix } : groups(task, answer).map((g) => g.net).find((n) => !aligned(n))!;
    return named(notAligned(net).vars);
  }
  const g = groups(task, answer).find((x) => x.net.prefix < smallestPrefix(x.hosts)!)!;
  return named({ ...size(g.net), hosts: g.hosts, best: smallestPrefix(g.hosts)!, fits: usable(smallestPrefix(g.hosts)!) });
}

// ---------------------------------------------------------------- the worked solution
/** The way to the right answer, from the same engine (i18n keys under labs.run). */
export function solveSubnet(task: SubnetTask): Line[] {
  const need = (hosts: number) => { const prefix = smallestPrefix(hosts)!; return { hosts, need: hosts + 2, total: total(prefix), prefix, usable: usable(prefix) }; };
  if (task.kind === 'size') return [line(null, 'work_need', need(task.hosts))];
  if (task.kind === 'range') {
    const net = { address: networkOf(addressOf(task.address), task.prefix), prefix: task.prefix };
    return [line(null, 'work_step', { prefix: task.prefix, total: total(task.prefix) }), line(null, 'work_between', { ...span(net), ip: task.address }),
      line(null, 'work_range', { from: showAddress(firstUsable(net.address, net.prefix)), to: showAddress(lastUsable(net.address, net.prefix)) })];
  }
  if (task.kind === 'split') {
    const nets = keyOf(task).networks!.map(netOf);
    return [line(null, 'work_order'), ...largestFirst(task.hosts).map((i) => line(null, 'work_place', { ...need(task.hosts[i]), ...span(nets[i]) }))];
  }
  return [...task.networks.map((n) => line(null, 'span', span(netOf(n)))), ...runSubnet(task, keyOf(task)).slice(-1)];
}
