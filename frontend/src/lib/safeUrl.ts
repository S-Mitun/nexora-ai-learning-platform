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
