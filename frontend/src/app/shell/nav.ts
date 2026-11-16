import {
  BarChart3, BookMarked, BookOpenText, Bot, Brain, FlaskConical, FolderOpen, GraduationCap, Home,
  Layers, ListChecks, ListTree, Network, Route, Settings, type LucideIcon,
} from 'lucide-react';

export interface NavItem {
  key: string;          // i18n key under nav.*
  path: string;
  icon: LucideIcon;
  stage: string;        // stage that delivers the hub (see docs/HUB_SPECIFICATIONS.md)
  ready: boolean;       // false → honest "built in stage NNR" page, never sample data
  description: string;  // the hub's single responsibility
}

export interface NavGroup { key: string; items: NavItem[] }

/** The 15 hubs, grouped exactly as specified in docs/HUB_SPECIFICATIONS.md. */
export const NAV: NavGroup[] = [
  {
    key: 'group_overview',
    items: [
      { key: 'home', path: '/', icon: Home, stage: '06R', ready: true,
        description: 'What should I do today? Continue learning, today’s activities, quick actions and your next step.' },
      { key: 'learning', path: '/learning', icon: GraduationCap, stage: '06R', ready: true,
        description: 'Your academic command centre: profile, subjects, curriculum, materials overview and history.' },
    ],
  },
  {
    key: 'group_academic',
    items: [
      { key: 'subjects', path: '/subjects', icon: Layers, stage: '07R', ready: false,
        description: 'A dedicated workspace for every subject: syllabus, materials, notes, practice and progress.' },
      { key: 'curriculum', path: '/curriculum', icon: ListTree, stage: '07R', ready: false,
        description: 'Your exact syllabus: regulation, units, topics, course outcomes, versions and topic mapping.' },
      { key: 'materials', path: '/materials', icon: FolderOpen, stage: '08R', ready: false,
        description: 'Your personal library: by subject, unit and topic, with processing status and mapping review.' },
      { key: 'pathways', path: '/pathways', icon: Route, stage: '22R', ready: false,
        description: 'What to learn next and in what order: curriculum order, prerequisites and personal routes.' },
    ],
  },
  {
    key: 'group_ai',
    items: [
      { key: 'assistant', path: '/assistant', icon: Bot, stage: '13R', ready: false,
        description: 'Ask questions across your materials and get answers cited to the exact page or slide.' },
      { key: 'notes', path: '/notes', icon: BookOpenText, stage: '14R', ready: false,
        description: 'Knowledge you created: AI and personal notes organised by subject, unit and topic.' },
      { key: 'practice', path: '/practice', icon: ListChecks, stage: '15R', ready: false,
        description: 'Assessments generated from your materials, graded with explanations and mistake analysis.' },
      { key: 'revision', path: '/revision', icon: BookMarked, stage: '16R', ready: false,
        description: 'What you must remember: flashcards scheduled by spaced repetition from your real answers.' },
    ],
  },
  {
    key: 'group_interactive',
    items: [
      { key: 'labs', path: '/labs', icon: FlaskConical, stage: '17R', ready: false,
        description: 'Experiment with real simulations in physics, chemistry, maths, CS, data science and engineering.' },
      { key: 'visual', path: '/visual', icon: Brain, stage: '18R', ready: false,
        description: 'Understand visually: step-by-step algorithms, neural networks, maths and data-science visuals.' },
      { key: 'maps', path: '/maps', icon: Network, stage: '19R', ready: false,
        description: 'How your concepts connect: editable mind maps and knowledge graphs linked to sources.' },
    ],
  },
  {
    key: 'group_analytics',
    items: [
      { key: 'progress', path: '/progress', icon: BarChart3, stage: '21R', ready: true,
        description: 'How much you have actually learned: activity now; mastery, coverage and gaps from 21R.' },
    ],
  },
  {
    key: 'group_account',
    items: [
      { key: 'settings', path: '/settings', icon: Settings, stage: '04R', ready: true,
        description: 'Account, academic profile, languages and learning preferences.' },
    ],
  },
];

export const NAV_ITEMS: NavItem[] = NAV.flatMap((g) => g.items);
