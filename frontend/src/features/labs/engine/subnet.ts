/**
 * IPv4 subnetting with whole numbers (Run My Mistake). An address is an unsigned 32 bit number; a size is a prefix from
 * /8 to /30. /31 and /32 follow special rules and are not covered. Every function is checked against Python's ipaddress
 * (subnetCases.json), and backend/app/labs/subnet.py gives the same answers on the server.
 */
export const MIN_PREFIX = 8;
export const MAX_PREFIX = 30;
const LAST_ADDRESS = 0xffffffff;

export interface Net { address: number; prefix: number }
export type Reason = 'broadcast' | 'outside';
/** How far the addresses reach. `computer` is the first one that cannot connect; null when every computer connects. */
export interface GiveOut { connected: number; computer: number | null; address: number | null; reason: Reason | null }

export const isPrefix = (p: number) => Number.isInteger(p) && p >= MIN_PREFIX && p <= MAX_PREFIX;
function need(prefix: number): void {
  if (!isPrefix(prefix)) throw new RangeError(`prefix /${prefix} is not between /${MIN_PREFIX} and /${MAX_PREFIX}`);
}

// ---------------------------------------------------------------- reading and writing
/** "192.168.10.0" to a number. Strict: four parts, 0 to 255, no spaces, no zeros in front. */
export function readAddress(text: string): number | null {
  const parts = text.split('.');
  if (parts.length !== 4 || !parts.every((p) => /^(0|[1-9][0-9]{0,2})$/.test(p) && Number(p) <= 255)) return null;
  return parts.reduce((n, p) => n * 256 + Number(p), 0);
}
export const showAddress = (n: number) => [24, 16, 8, 0].map((s) => (n >>> s) & 255).join('.');

/** "192.168.10.0/26" to an address and a prefix; the address may be any address, also one that is no network address. */
export function readNetwork(text: string): Net | null {
  const m = /^([0-9.]+)\/([1-9][0-9]?)$/.exec(text);
  const address = m ? readAddress(m[1]) : null;
  const prefix = m ? Number(m[2]) : NaN;
  return address === null || !isPrefix(prefix) || text !== `${m![1]}/${prefix}` ? null : { address, prefix };
}
export const showNetwork = (n: Net) => `${showAddress(n.address)}/${n.prefix}`;

// ---------------------------------------------------------------- one network
export function maskOf(prefix: number): number { need(prefix); return (LAST_ADDRESS << (32 - prefix)) >>> 0; }
export function prefixOfMask(mask: number): number | null {
  for (let p = MIN_PREFIX; p <= MAX_PREFIX; p += 1) if (maskOf(p) === mask) return p;
  return null;
}
/** All addresses, the two reserved ones included. */
export function total(prefix: number): number { need(prefix); return 2 ** (32 - prefix); }
/** Addresses for computers: all but the network address and the broadcast address. */
export const usable = (prefix: number) => total(prefix) - 2;
export const networkOf = (address: number, prefix: number) => (address & maskOf(prefix)) >>> 0;
export const broadcastOf = (address: number, prefix: number) => networkOf(address, prefix) + total(prefix) - 1;
export const firstUsable = (address: number, prefix: number) => networkOf(address, prefix) + 1;
export const lastUsable = (address: number, prefix: number) => broadcastOf(address, prefix) - 1;
export const isNetworkAddress = (address: number, prefix: number) => networkOf(address, prefix) === address;
export const contains = (network: number, prefix: number, address: number) => networkOf(address, prefix) === networkOf(network, prefix);

/** The addresses both networks hold, or null. */
export function shared(a: Net, b: Net): { from: number; to: number } | null {
  const from = Math.max(networkOf(a.address, a.prefix), networkOf(b.address, b.prefix));
  const to = Math.min(broadcastOf(a.address, a.prefix), broadcastOf(b.address, b.prefix));
  return from <= to ? { from, to } : null;
}
export const overlaps = (a: Net, b: Net) => shared(a, b) !== null;

// ---------------------------------------------------------------- sizes and plans
/** The smallest network with room for this many computers, or null when even /8 is too small. */
export function smallestPrefix(hosts: number): number | null {
  if (!Number.isInteger(hosts) || hosts < 1) return null;
  for (let p = MAX_PREFIX; p >= MIN_PREFIX; p -= 1) if (usable(p) >= hosts) return p;
  return null;
}

/** The order of work: largest group first; equal groups keep their order. */
export const largestFirst = (hosts: number[]) => hosts.map((_, i) => i).sort((a, b) => hosts[b] - hosts[a] || a - b);

/** One network for each group, in the order asked: largest first, each at the next address that is aligned to its size.
 *  Null means it does not fit: largest first leaves no holes, so then no other order fits either. */
export function splitBlock(block: Net, hosts: number[]): Net[] | null {
  if (!isNetworkAddress(block.address, block.prefix) || hosts.length === 0) return null;
  const end = broadcastOf(block.address, block.prefix);
  const out: Net[] = new Array(hosts.length);
  let next = block.address;
  for (const i of largestFirst(hosts)) {
    const prefix = smallestPrefix(hosts[i]);
    if (prefix === null) return null;
    const size = total(prefix);
    const start = Math.ceil(next / size) * size;
    if (start + size - 1 > end) return null;
    out[i] = { address: start, prefix };
    next = start + size;
  }
  return out;
}

/** Gives computer 1 the address after `network`, computer 2 the one after that, and so on, until one cannot connect. */
export function giveOut(network: number, prefix: number, hosts: number): GiveOut {
  const last = broadcastOf(network, prefix);
  const room = Math.max(0, last - 1 - network); // addresses between the starting one and the broadcast address
  if (hosts <= room) return { connected: hosts, computer: null, address: null, reason: null };
  const address = network + room + 1;
  return { connected: room, computer: room + 1, address: address > LAST_ADDRESS ? null : address, reason: address === last ? 'broadcast' : 'outside' };
}
