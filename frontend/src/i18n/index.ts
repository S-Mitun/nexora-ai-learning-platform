import i18n from 'i18next';
import { initReactI18next } from 'react-i18next';
import { resources as shellResources } from './resources';
import { workspaceStrings } from './workspace';
import { curriculumStrings } from './curriculum';
import { materialsStrings } from './materials';
import { syllabusDetailsStrings } from './syllabusDetails';
import { documentStrings } from './documents';
import { jobStrings } from './jobs';
import { assistantStrings } from './assistant';
import { notesStrings } from './notes';
import { practiceStrings } from './practice';
import { coachStrings } from './coach';
import { checkerStrings } from './checker';
import { revisionStrings } from './revision';
import { labsStrings } from './labs';
import type { Language } from '../types';

export const LANGUAGES: { value: Language; label: string; native: string }[] = [
  { value: 'en', label: 'English', native: 'English' },
  { value: 'ta', label: 'Tamil', native: 'தமிழ்' },
  { value: 'te', label: 'Telugu', native: 'తెలుగు' },
];

type Tree = { [key: string]: string | Tree };

/** Deep-merge string trees so feature bundles can extend shared namespaces (common, events, …). */
function merge(...trees: Tree[]): Tree {
  const out: Tree = {};
  for (const tree of trees) {
    for (const [k, v] of Object.entries(tree)) {
      const prev = out[k];
      out[k] = typeof v === 'object' && typeof prev === 'object' ? merge(prev, v) : v;
    }
  }
  return out;
}

const resources = Object.fromEntries(
  (['en', 'ta', 'te'] as const).map((lng) => [
    lng, { translation: merge(shellResources[lng].translation as unknown as Tree, workspaceStrings[lng] as unknown as Tree,
      curriculumStrings[lng] as unknown as Tree, materialsStrings[lng] as unknown as Tree,
      syllabusDetailsStrings[lng] as unknown as Tree, documentStrings[lng] as unknown as Tree,
      jobStrings[lng] as unknown as Tree, assistantStrings[lng] as unknown as Tree,
      notesStrings[lng] as unknown as Tree, practiceStrings[lng] as unknown as Tree,
      revisionStrings[lng] as unknown as Tree, labsStrings[lng] as unknown as Tree,
      coachStrings[lng] as unknown as Tree, checkerStrings[lng] as unknown as Tree) },
  ]),
);

void i18n.use(initReactI18next).init({
  resources,
  lng: 'en',
  fallbackLng: 'en',
  interpolation: { escapeValue: false }, // React already escapes output
  returnNull: false,
});

/** Applies a UI language to i18next and the document (fonts, screen readers). */
export function applyUiLanguage(lang: Language): void {
  if (i18n.language !== lang) void i18n.changeLanguage(lang);
  document.documentElement.lang = lang;
}

export default i18n;
