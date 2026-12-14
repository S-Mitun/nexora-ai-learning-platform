import type { PracticeLevel, PracticeSetFull, QuestionType } from '../../types';

export type MasteryWord = 'none' | 'few' | 'not_yet' | 'getting_there' | 'confident' | 'mastered';
export type Change = 'better' | 'lower' | 'same' | 'unknown';
export type GapKind = 'wrong_mark' | 'weak' | 'fading' | 'untested';

export interface TopicMastery {
  word: Exclude<MasteryWord, 'none'>; answers: number; right: number; score: number | null; needed: number;
  by_level: Partial<Record<PracticeLevel, { answers: number; score: number; reached: boolean }>>;
  next_level: PracticeLevel | null; cards: number; recall: number | null; last_at: string | null;
}
export interface TopicProgress {
  id: string; title: string; status: 'not_started' | 'in_progress' | 'completed'; subtopics: number; mastery: TopicMastery | null;
  files: number; files_waiting: number; questions: number; cards: number; recall: number | null; reviewed_cards: number;
}
export interface UnitProgress { id: string; number: number | null; title: string; topics: TopicProgress[] }
export interface SubjectProgressRow {
  subject_id: string; name: string; has_syllabus: boolean; topics: number; completed: number; in_progress: number;
  with_files: number; practised: number; answers: number; mastery: Record<MasteryWord, number>; units?: UnitProgress[];
}
export interface Point { from: string; to: string; count: number; share: number | null }
export interface Series {
  now: { count: number; right: number; share: number | null }; before: { count: number; right: number; share: number | null };
  points_now: Point[]; points_before: Point[]; change: Change;
}
export interface Gap {
  kind: GapKind; topic_id: string; title: string; subject_id: string; subject: string; answers: number; right: number;
  recall: number | null; cards: number; level: PracticeLevel;
}
export interface ProgressOverview {
  period: { days: number; from: string; to: string; before_from: string; before_to: string };
  minimum: { answers: number; share: number; compare: number };
  mastery_source: string;
  mastery_trained: boolean; // false: published parameters, never called a trained model
  subjects: SubjectProgressRow[];
  gaps: Gap[];
  practice: Series & { by_level: { level: PracticeLevel; count: number; share: number | null }[] };
  revision: Series & { reviews: { now: number; before: number }; cards: number };
  labs: null | (Series & { done: { now: number; before: number }; by_kind: Record<'experiment' | 'question' | 'code', number> });
}

export interface MistakeGroup { key: string; title?: string; asked: number; wrong: number; stands_out: boolean }
export interface WrongIdea {
  key: string; topic_id: string | null; topic: string; subject_id: string | null; question_id: string; level: PracticeLevel;
  times: number; asked: number; repaired: boolean; last_at: string;
  passage: { quote: string; title: string | null; material_id: string | null; page_from: number | null; page_to: number | null;
    url: string | null; license: string | null; grounding: 'material' | 'general' };
  wrong: { question_id: string; type: QuestionType; level: PracticeLevel; stem: string; said: string; right: string;
    explanation: string; at: string; times: number }[];
}
export interface MistakePatterns {
  answers: number; wrong: number; minimum: number; by_topic: MistakeGroup[]; by_type: MistakeGroup[]; by_level: MistakeGroup[];
  wrong_options: { text: string; times: number; questions: number; topic_id: string | null; topic: string }[];
  ideas: WrongIdea[];
}

export interface Spread { middle: number; low: number; high: number }
export interface MemoryForecast {
  exam: string | null; today: string; exams: { title: string; subject_id: string; date: string }[]; target: number;
  reviewed_cards: number; all_cards: number;
  forecast: null | {
    cards: number; new_cards: number; without: Spread | null; with: Spread | null; reviews: number;
    topics: { topic_id: string; title: string; cards: number; without: number; with: number }[];
    weakest: { id: string; front: string; title: string; without: number; low: number; high: number; expected: number; reviews: number }[];
  };
  back_test: { status: 'not_enough'; counted: number; needed: number } | {
    status: 'ready'; counted: number; needed: number; predicted: number; happened: number;
    verdict: 'close' | 'too_hopeful' | 'too_careful';
    bands: { from: number; to: number; reviews: number; predicted: number | null; happened: number | null }[];
  };
}
export type RepairSet = PracticeSetFull;
