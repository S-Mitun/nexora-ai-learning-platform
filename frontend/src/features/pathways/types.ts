/** Learning Pathways (22R). Mirrors backend/app/pathways and backend/app/api/v1/pathways.py. */
import type { TopicStatus } from '../../types';
import type { MapLevel } from '../maps/types';

export type SuggestionKind = 'plan_today' | 'revise_due' | 'revise_difficult' | 'learn_first' | 'practise_weak' | 'continue_topic'
  | 'next_topic' | 'stretch' | 'link_file' | 'open_file';

export interface Suggestion {
  key: string;
  kind: SuggestionKind;
  title: string;
  subject_id: string | null;
  subject: string;
  topic_id: string | null;
  /** The reasons: i18n keys under pathways.* with the real numbers. */
  why: { key: string; params: Record<string, string | number> }[];
  parts: { name: string; points: number }[];
  score: number;
  level?: MapLevel;
  count?: number;
  material_id?: string;
  page?: number | null;
  plan_id?: string;
}

export interface NextSteps {
  suggestions: Suggestion[];
  basis: { topics: number; done: number; answers: number; due: number; files: number; min_answers: number; level_answers: number };
}

export interface MasteryWord { word: 'few' | 'weak' | 'fair' | 'strong'; score: number; answers: number; basis: 'practice' | 'model' }

export interface OrderTopic {
  id: string;
  title: string;
  status: TopicStatus;
  subtopics: number;
  mastery: MasteryWord | null;
  needs: { id: string; title: string; done: boolean }[];
}

export interface StudyOrder {
  subject: { id: string; name: string; has_syllabus: boolean };
  units: { id: string; number: number | null; title: string; topics: OrderTopic[] }[];
  topics: number;
  done: number;
}

export interface TopicRoute {
  topic: { id: string; title: string; subject_id: string | null };
  levels: { level: MapLevel; state: 'reached' | 'now' | 'later'; answers: number; score: number | null; article: boolean; questions: number; cards: number }[];
  rule: { answers: number; score: number };
}

export interface PathStep { id: string; path_id: string; topic_id: string | null; title: string; position: number; done_at: string | null }
export interface LearningPath { id: string; subject_id: string | null; title: string; created_at: string; steps: PathStep[] }

export interface PlanSummary {
  enough: boolean;
  days: number;
  minutes_available: number;
  minutes_needed: number;
  topics_planned: number;
  already_done: number;
  final_review: boolean;
  revisions: number;
  revisions_skipped: number;
  refresh_skipped: number;
  rescued: { topic_id: string; title: string; for: string; weak: boolean }[];
  left_out: { topic_id: string; title: string; minutes: number }[];
  extra_daily: number;
}

export interface PlanTask {
  id: string;
  topic_id: string | null;
  title: string | null;
  day: string;
  position: number;
  kind: 'study' | 'rescue' | 'revise' | 'final';
  minutes: number;
  part: number;
  parts: number;
  reason: { key?: string; topic?: string; n?: number; days?: number };
  done_at: string | null;
}

export interface ExamPlan {
  plan: {
    id: string; subject_id: string; title: string; exam_date: string; daily_minutes: number; topic_minutes: number;
    days_off: number[]; off_dates: string[]; unit_ids: string[]; summary: PlanSummary; planned_on: string; days_left: number;
  };
  tasks: PlanTask[];
  today: string;
  missed: number;
  missed_days: number;
}

export interface PlanHead {
  id: string; subject_id: string; title: string; exam_date: string; days_left: number; tasks: number; done: number; today: number; missed: number;
}

export interface PlanInput {
  subject_id: string; title: string; exam_date: string; daily_minutes: number; topic_minutes: number; days_off: number[]; off_dates: string[]; unit_ids: string[];
}
