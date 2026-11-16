import {
  BarChart3, BookMarked, BookOpenText, Bot, Brain, FlaskConical, FolderOpen, GraduationCap, Home,
  Layers, ListChecks, Network, Settings, type LucideIcon,
} from 'lucide-react';

export interface NavItem {
  key: string;          // i18n key under nav.*
  path: string;
  icon: LucideIcon;
  stage: string;        // stage that delivers the module
  ready: boolean;       // false → honest "built in stage NNR" page, never sample data
  description: string;  // used by the module page and command palette
}

export interface NavGroup { key: string; items: NavItem[] }

export const NAV: NavGroup[] = [
  {
    key: 'group_learn',
    items: [
      { key: 'home', path: '/', icon: Home, stage: '06R', ready: false,
        description: 'Your personal overview: recent activity, continue learning, revision due and recommendations.' },
      { key: 'learning', path: '/learning', icon: GraduationCap, stage: '06R', ready: false,
        description: 'Everything you are studying in this academic context, in one coordinated view.' },
      { key: 'subjects', path: '/subjects', icon: Layers, stage: '07R', ready: false,
        description: 'Subjects, units, topics and syllabus — the structure every other module uses.' },
      { key: 'materials', path: '/materials', icon: FolderOpen, stage: '08R', ready: false,
        description: 'Upload textbooks, notes, slides and scans; private storage with indexing status.' },
    ],
  },
  {
    key: 'group_create',
    items: [
      { key: 'assistant', path: '/assistant', icon: Bot, stage: '13R', ready: false,
        description: 'Ask questions across your materials and get answers cited to the exact page or slide.' },
      { key: 'notes', path: '/notes', icon: BookOpenText, stage: '14R', ready: false,
        description: 'Generate and edit source-linked study notes, summaries, formula sheets and glossaries.' },
      { key: 'practice', path: '/practice', icon: ListChecks, stage: '15R', ready: false,
        description: 'Assessments generated from your materials, graded with explanations.' },
      { key: 'revision', path: '/revision', icon: BookMarked, stage: '16R', ready: false,
        description: 'Flashcards with spaced repetition scheduled from your real answers.' },
    ],
  },
  {
    key: 'group_explore',
    items: [
      { key: 'labs', path: '/labs', icon: FlaskConical, stage: '17R', ready: false,
        description: 'Interactive simulations for physics, chemistry, maths, CS, data science and engineering.' },
      { key: 'visual', path: '/visual', icon: Brain, stage: '18R', ready: false,
        description: 'Step-by-step algorithm, neural-network and data-science visualisations.' },
      { key: 'maps', path: '/maps', icon: Network, stage: '19R', ready: false,
        description: 'Editable mind maps and concept graphs linked to their sources.' },
    ],
  },
  {
    key: 'group_track',
    items: [
      { key: 'progress', path: '/progress', icon: BarChart3, stage: '21R', ready: false,
        description: 'Topic mastery, assessment trends and knowledge gaps from your genuine activity.' },
      { key: 'settings', path: '/settings', icon: Settings, stage: '04R', ready: true,
        description: 'Account, languages, academic contexts and learning preferences.' },
    ],
  },
];

export const NAV_ITEMS: NavItem[] = NAV.flatMap((g) => g.items);
