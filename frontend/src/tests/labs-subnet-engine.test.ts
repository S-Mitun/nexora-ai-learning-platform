/** Run My Mistake, subnetting: our engine against answers made with Python's ipaddress (ml/labs/make_subnet_cases.py). */
import { describe, expect, it } from 'vitest';
import cases from '../features/labs/engine/subnetCases.json';
import {
  broadcastOf, contains, firstUsable, giveOut, isNetworkAddress, lastUsable, maskOf, networkOf, overlaps, prefixOfMask, readAddress, readNetwork,
  showAddress, showNetwork, smallestPrefix, splitBlock, total, usable,
} from '../features/labs/engine/subnet';

const at = (text: string) => readAddress(text)!;
const net = (text: string) => readNetwork(text)!;
type Row = (string | number | boolean | null)[];
/** Every case is compared; the first few that differ are shown. */
function same(rows: unknown[], engine: (row: never) => unknown, truth: (row: never) => unknown) {
  const wrong = rows.filter((r) => JSON.stringify(engine(r as never)) !== JSON.stringify(truth(r as never)));
  expect(wrong.slice(0, 5).map((r) => ({ case: r, engine: engine(r as never) }))).toEqual([]);
  return rows.length - wrong.length;
}

describe('the truth cases from Python ipaddress', () => {
  it('reads and writes addresses strictly', () => {
    expect(same(cases.address, ([t]: [string]) => readAddress(t), ([, n]: Row) => n)).toBe(cases.address.length);
    expect(same(cases.address.filter(([, n]) => n !== null), ([, n]: [string, number]) => showAddress(n), ([t]: Row) => t)).toBeGreaterThan(200);
  });
  it('masks', () => {
    expect(same(cases.mask, ([m]: [string]) => prefixOfMask(at(m)), ([, p]: Row) => p)).toBe(cases.mask.length);
  });
  it('network, broadcast, usable range and count', () => {
    expect(same(cases.network, ([a, p]: [string, number]) => [a, p, ...[maskOf(p), networkOf(at(a), p), broadcastOf(at(a), p), firstUsable(at(a), p), lastUsable(at(a), p)].map(showAddress), usable(p), isNetworkAddress(at(a), p)], (r: Row) => r)).toBe(cases.network.length);
  });
  it('the smallest network for a number of computers', () => {
    expect(same(cases.smallest, ([h]: [number]) => smallestPrefix(h), ([, p]: Row) => p)).toBe(cases.smallest.length);
  });
  it('contains and overlap', () => {
    expect(same(cases.contains, ([n, p, a]: [string, number, string]) => contains(at(n), p, at(a)), (r: Row) => r[3])).toBe(cases.contains.length);
    expect(same(cases.overlap, ([a, b]: [string, string]) => overlaps(net(a), net(b)), (r: Row) => r[2])).toBe(cases.overlap.length);
    expect(same(cases.overlap, ([a, b]: [string, string]) => overlaps(net(b), net(a)), (r: Row) => r[2])).toBe(cases.overlap.length);
  });
  it('splitting a block, or an honest "does not fit"', () => {
    expect(same(cases.split, ([block, hosts]: [string, number[]]) => splitBlock(net(block), hosts)?.map(showNetwork) ?? null, (r: unknown[]) => r[2])).toBe(cases.split.length);
  });
  it('giving out addresses one by one', () => {
    expect(same(cases.give, ([a, p, h]: [string, number, number]) => {
      const g = giveOut(at(a), p, h);
      return [g.connected, g.computer, g.address === null ? null : showAddress(g.address), g.reason];
    }, (r: Row) => r.slice(3))).toBe(cases.give.length);
  });
});

describe('the examples in the project report', () => {
  it('63 computers need /25', () => expect(smallestPrefix(63)).toBe(25));
  it('/26 in 192.168.10.0 has 62 usable addresses', () => expect(usable(26)).toBe(62));
  it('/26: computer 63 would get 192.168.10.63, the broadcast address', () => {
    expect(giveOut(at('192.168.10.0'), 26, 63)).toEqual({ connected: 62, computer: 63, address: at('192.168.10.63'), reason: 'broadcast' });
    expect(showAddress(broadcastOf(at('192.168.10.0'), 26))).toBe('192.168.10.63');
  });
  it('/25 has 126 usable addresses, so all 63 computers connect', () => {
    expect(usable(25)).toBe(126);
    expect(giveOut(at('192.168.10.0'), 25, 63)).toEqual({ connected: 63, computer: null, address: null, reason: null });
  });
  it('192.168.10.0/24 for 50, 25 and 10 computers gives .0/26, .64/27, .96/28', () => {
    expect(splitBlock(net('192.168.10.0/24'), [50, 25, 10])!.map(showNetwork)).toEqual(['192.168.10.0/26', '192.168.10.64/27', '192.168.10.96/28']);
  });
});

describe('what the engine refuses', () => {
  it('prefixes outside /8 to /30, also /31 and /32', () => {
    for (const p of [0, 7, 31, 32, -1, 24.5, NaN]) expect(() => total(p)).toThrow(RangeError);
    expect(['10.0.0.0/7', '10.0.0.0/31', '10.0.0.0/024', '10.0.0.0', '10.0.0.0/', '10.0.0/24', '10.0.0.0/2a', '10.0.0.0/24/1'].map(readNetwork)).toEqual(Array(8).fill(null));
    expect(readNetwork(' 10.0.0.0/8 ')).toBeNull(); // the screen trims, the engine does not guess
  });
  it('numbers of computers that are not whole and positive', () => {
    expect([0, -1, 2.5, NaN, 16777215].map(smallestPrefix)).toEqual([null, null, null, null, null]);
    expect(smallestPrefix(16777214)).toBe(8);
  });
});
