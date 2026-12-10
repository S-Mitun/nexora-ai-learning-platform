import {
  BarChart3, BookMarked, BookOpenText, Bot, FlaskConical, Home, Layers, ListChecks, Route, Settings, type LucideIcon,
} from 'lucide-react';

export interface NavItem {
  key: string;          // i18n key under nav.*
  path: string;
  icon: LucideIcon;
  stage: string;        // stage that delivers the hub (see docs/HUB_SPECIFICATIONS.md)
  ready: boolean;       // false → honest "coming soon" page, never sample data
  description: string;  // the hub's single responsibility
}

export interface NavGroup { key: string; items: NavItem[] }

/** The 10 hubs (U2 merged 15 into 10), grouped as in docs/HUB_SPECIFICATIONS.md. */
export const NAV: NavGroup[] = [
  {
    key: 'group_overview',
    items: [
      { key: 'home', path: '/', icon: Home, stage: '06R', ready: true,
        description: 'What to do today, and your learning at a glance: profile, subjects and history.' },
    ],
  },
  {
    key: 'group_academic',
    items: [
      { key: 'subjects', path: '/subjects', icon: Layers, stage: '07R', ready: true,
        description: 'Every subject with its syllabus, units, topics and files.' },
      { key: 'pathways', path: '/pathways', icon: Route, stage: '22R', ready: false,
        description: 'What to learn next and in what order, with mind maps of how topics connect.' },
    ],
  },
  {
    key: 'group_ai',
    items: [
      { key: 'assistant', path: '/assistant', icon: Bot, stage: '13R', ready: true,
        description: 'Ask questions across your files and get answers cited to the exact page or slide.' },
      { key: 'notes', path: '/notes', icon: BookOpenText, stage: '14R', ready: true,
        description: 'Your AI and personal notes, by subject, unit and topic.' },
      { key: 'practice', path: '/practice', icon: ListChecks, stage: '15R', ready: true,
        description: 'Tests made from your files, marked with reasons.' },
      { key: 'revision', path: '/revision', icon: BookMarked, stage: '16R', ready: true,
        description: 'Flashcards timed to what you are about to forget.' },
    ],
  },
  {
    key: 'group_interactive',
    items: [
      { key: 'labs', path: '/labs', icon: FlaskConical, stage: '17R', ready: false,
        description: 'Try experiments and see ideas move: simulations and visual explainers.' },
    ],
  },
  {
    key: 'group_analytics',
    items: [
      { key: 'progress', path: '/progress', icon: BarChart3, stage: '21R', ready: true,
        description: 'What you have done and how much you have learned.' },
    ],
  },
  {
    key: 'group_account',
    items: [
      { key: 'settings', path: '/settings', icon: Settings, stage: '04R', ready: true,
        description: 'Account, academic profile, languages and notifications.' },
    ],
  },
];

export const NAV_ITEMS: NavItem[] = NAV.flatMap((g) => g.items);
