/** Gap Map. Mirrors backend/app/gaps (rules.py, service.py). */
export const REASONS = ['wrong', 'needs_help', 'checking', 'fading', 'not_practised', 'few', 'no_notes', 'going', 'fixed', 'solid'] as const;
export type Reason = (typeof REASONS)[number];
export type NextStep = 'run_mistake' | 'alone' | 'check_again' | 'cards' | 'try_first' | 'one_more' | 'add_notes' | 'practise' | 'none';
export interface Counted { answers?: number; right?: number }

export interface GapTopic {
  id: string;
  title: string;
  status: 'not_started' | 'in_progress' | 'completed';
  reason: Reason;
  next: NextStep;
  facts: Counted & { needed?: number; files?: number; cards?: number; sure_wrong?: number; mistake?: string };
  alone: Counted;
  helped: Counted;
  check_from: string | null;
  word: string | null;
}

export interface GapMap {
  subject: { id: string; name: string; has_syllabus: boolean };
  units: { id: string; number: number | null; title: string; topics: GapTopic[] }[];
  topics: number;
  counts: Partial<Record<Reason, number>>;
  alone: Counted;
  helped: Counted;
  next: string | null;
  rules: { min_answers: number; fix_days: number };
}
