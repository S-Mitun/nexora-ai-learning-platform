/**
 * Free replacement for Supabase's paid "leaked password protection": before a password is set, check it against the
 * Have I Been Pwned "Pwned Passwords" list with k-anonymity — only the first 5 characters of the password's SHA-1 hash
 * leave the browser; the service returns every leaked hash with that prefix and the match is done here. The password
 * itself is never sent anywhere except Supabase Auth. `Add-Padding` hides the true size of the response.
 * If the service cannot be reached, the password is not blocked (the check is a safety net, not a gate).
 */
const RANGE_URL = 'https://api.pwnedpasswords.com/range/';
const TIMEOUT_MS = 4000;

async function sha1Hex(text: string): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-1', new TextEncoder().encode(text));
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, '0')).join('').toUpperCase();
}

/** How many times this password appears in known breaches (0 = not found), or null when the check could not run. */
export async function breachCount(password: string, fetcher: typeof fetch = fetch): Promise<number | null> {
  try {
    const hash = await sha1Hex(password);
    const prefix = hash.slice(0, 5);
    const suffix = hash.slice(5);
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), TIMEOUT_MS);
    try {
      const res = await fetcher(`${RANGE_URL}${prefix}`, { headers: { 'Add-Padding': 'true' }, signal: controller.signal });
      if (!res.ok) return null;
      for (const line of (await res.text()).split('\n')) {
        const [rest, count] = line.trim().split(':');
        if (rest === suffix) return Number(count) || 0;
      }
      return 0;
    } finally {
      clearTimeout(timer);
    }
  } catch {
    return null;
  }
}

export class LeakedPasswordError extends Error {
  constructor() {
    super('This password has appeared in a data breach, so attackers try it first. Please choose a different one.');
    this.name = 'LeakedPasswordError';
  }
}

/** Throws LeakedPasswordError when the password is known to be leaked; otherwise resolves. */
export async function assertNotLeaked(password: string, fetcher: typeof fetch = fetch): Promise<void> {
  const count = await breachCount(password, fetcher);
  if (count && count > 0) throw new LeakedPasswordError();
}
