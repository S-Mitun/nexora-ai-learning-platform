/** A web address that came from a file, a web page or an AI, ready for a link (23R).
 * Only http and https pass: `javascript:`, `data:` and the like would run or show something in Nexora's name. */
export function safeUrl(url: string | null | undefined): string | undefined {
  if (!url) return undefined;
  try {
    const parsed = new URL(url.trim());
    return parsed.protocol === 'https:' || parsed.protocol === 'http:' ? parsed.href : undefined;
  } catch {
    return undefined; // not a full address: nothing to open
  }
}

/** Opens an outside page in a new tab that cannot reach back into Nexora. */
export function openOutside(url: string | null | undefined): void {
  const safe = safeUrl(url);
  if (safe) window.open(safe, '_blank', 'noopener,noreferrer');
}

/** A page inside Nexora from a stored link or an address ("/revision"). Anything that a browser could read as another
 * site ("//evil.example", "/\evil.example", with a tab inside) opens Home instead: react-router 6 follows those
 * (GHSA-wrjc-x8rr-h8h6, GHSA-7m2v-44vx-v55w). */
export function innerPath(path: string | null | undefined): string {
  // eslint-disable-next-line no-control-regex
  return path && /^\/(?![/\\])/.test(path) && !/[\\\u0000-\u001f]/.test(path) ? path : '/';
}
