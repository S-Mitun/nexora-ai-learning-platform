import { describe, expect, it, vi } from 'vitest';
import { assertNotLeaked, breachCount, LeakedPasswordError } from '../lib/pwned';

// SHA-1("password") = 5BAA61E4C9B93F3F0682250B6CF8331B7EE68FD8
const PREFIX = '5BAA6';
const SUFFIX = '1E4C9B93F3F0682250B6CF8331B7EE68FD8';

function service(body: string, ok = true) {
  return vi.fn(async (_url: string, _init?: RequestInit) => new Response(body, { status: ok ? 200 : 503 }));
}

describe('free leaked-password check (k-anonymity)', () => {
  it('sends only the first 5 characters of the hash and finds the match locally', async () => {
    const fetcher = service(`0018A45C4D1DEF81644B54AB7F969B88D65:1\r\n${SUFFIX}:9545824\r\nFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFF:0`);
    expect(await breachCount('password', fetcher as unknown as typeof fetch)).toBe(9545824);
    const [url, init] = fetcher.mock.calls[0];
    expect(url).toBe(`https://api.pwnedpasswords.com/range/${PREFIX}`);
    expect(new URL(url).pathname).toBe(`/range/${PREFIX}`);  // nothing but the 5-character prefix of the hash
    expect((init?.headers as Record<string, string>)['Add-Padding']).toBe('true');
  });

  it('refuses a leaked password and lets an unknown one through', async () => {
    await expect(assertNotLeaked('password', service(`${SUFFIX}:3`) as unknown as typeof fetch))
      .rejects.toBeInstanceOf(LeakedPasswordError);
    await expect(assertNotLeaked('password', service('0018A45C4D1DEF81644B54AB7F969B88D65:2') as unknown as typeof fetch))
      .resolves.toBeUndefined();
  });

  it('never blocks anyone when the service cannot be reached (padding lines with 0 are not leaks)', async () => {
    expect(await breachCount('password', service('', false) as unknown as typeof fetch)).toBeNull();
    const down = vi.fn(async () => { throw new TypeError('network'); });
    await expect(assertNotLeaked('password', down as unknown as typeof fetch)).resolves.toBeUndefined();
    expect(await breachCount('password', service(`${SUFFIX}:0`) as unknown as typeof fetch)).toBe(0);
  });
});
