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
import { revisionStrings } from './revision';
import { limitStrings } from './limits';
import { labsStrings } from './labs';
import { mapsStrings } from './maps';
import { pathwaysStrings } from './pathways';
import { securityStrings } from './security';
import { progressStrings } from './progress';
import { gapsStrings } from './gaps';
import { loopStrings } from './loop';
import { sectionStrings } from './sections';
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

/** Every feature's texts, one line each (a new feature adds its import above and its line here). */
const BUNDLES: Record<Language, unknown>[] = [
  workspaceStrings,
  curriculumStrings,
  materialsStrings,
  syllabusDetailsStrings,
  documentStrings,
  jobStrings,
  assistantStrings,
  notesStrings,
  practiceStrings,
  coachStrings,
  revisionStrings,
  limitStrings,
  labsStrings,
  mapsStrings,
  pathwaysStrings,
  securityStrings,
  progressStrings,
  gapsStrings,
  loopStrings,
  sectionStrings,
];

const resources = Object.fromEntries(
  (['en', 'ta', 'te'] as const).map((lng) => [
    lng, { translation: merge(shellResources[lng].translation as unknown as Tree,
      ...BUNDLES.map((b) => b[lng] as Tree)) },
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
