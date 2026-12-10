import { describe, expect, it } from 'vitest';
import i18n from '../i18n';
import gapFile from './i18n-gap.json';

const gap: Record<'ta' | 'te', string[]> = gapFile;

/** U1: every UI string exists in English, Tamil and Telugu, and none uses an em or en dash (owner rule). */
type Tree = { [key: string]: string | Tree };

function flatten(tree: Tree, prefix = ''): Map<string, string> {
  const out = new Map<string, string>();
  for (const [k, v] of Object.entries(tree)) {
    const key = prefix ? `${prefix}.${k}` : k;
    if (typeof v === 'string') out.set(key, v);
    else for (const [kk, vv] of flatten(v, key)) out.set(kk, vv);
  }
  return out;
}

const bundle = (lng: string) => flatten(i18n.getResourceBundle(lng, 'translation') as Tree);

describe('UI strings', () => {
  const en = bundle('en');

  it.each(['ta', 'te'] as const)('%s has every English key except the known gap, and no extra ones', (lng) => {
    const other = bundle(lng);
    const known = new Set(gap[lng]);
    const missing = [...en.keys()].filter((k) => !other.has(k));
    const newGaps = missing.filter((k) => !known.has(k));
    const fixedButListed = gap[lng].filter((k) => other.has(k) || !en.has(k));
    const extra = [...other.keys()].filter((k) => !en.has(k));
    expect({ newGaps, fixedButListed, extra }).toEqual({ newGaps: [], fixedButListed: [], extra: [] });
  });

  it.each(['en', 'ta', 'te'])('%s has no em or en dashes', (lng) => {
    const dashed = [...bundle(lng)].filter(([, v]) => /[–—]/.test(v)).map(([k]) => k);
    expect(dashed).toEqual([]);
  });

  it.each(['ta', 'te'])('%s strings are not empty', (lng) => {
    const empty = [...bundle(lng)].filter(([, v]) => !v.trim()).map(([k]) => k);
    expect(empty).toEqual([]);
  });
});
