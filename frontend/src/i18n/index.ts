import i18n from 'i18next';
import { initReactI18next } from 'react-i18next';
import { resources as shellResources } from './resources';
import { workspaceStrings } from './workspace';
import type { Language } from '../types';

export const LANGUAGES: { value: Language; label: string; native: string }[] = [
  { value: 'en', label: 'English', native: 'English' },
  { value: 'ta', label: 'Tamil', native: 'தமிழ்' },
  { value: 'te', label: 'Telugu', native: 'తెలుగు' },
];

const resources = Object.fromEntries(
  (['en', 'ta', 'te'] as const).map((lng) => [
    lng, { translation: { ...shellResources[lng].translation, ...workspaceStrings[lng] } },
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
