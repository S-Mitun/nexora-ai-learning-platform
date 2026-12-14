import type { Change, Level, LabSpec } from './engine/spec';
import type { Given } from './engine/model';

export type Help = 'full' | 'partial' | 'own';
export interface ExperimentIn {
  lab_key: string; kind: 'experiment' | 'question' | 'code'; level: Level; help?: Help | null; title: string;
  subject_id?: string | null; topic_id?: string | null; topic_lab_id?: string | null;
  settings: { given?: Given[]; change?: { what: string; unit?: string; from: number; to: number }; code?: string; [k: string]: unknown };
  prediction?: { choice?: string; number?: number | null; [k: string]: unknown } | null;
  result: { what?: string; n?: string | number; unit?: string; before?: number; after?: number; change?: Change; answer?: number; text?: string; [k: string]: unknown };
  correct: boolean | null; explanation?: string | null;
}
export interface Experiment extends ExperimentIn { id: string; checked_by: 'browser' | 'server'; created_at: string; updated_at: string }
export interface Share { total: number; right: number }
export interface LabResults {
  saved: number; predictions: Share; questions: Share; own_questions: Share;
  labs: { lab_key: string; saved: number; last: string; predictions: Share; questions: Share }[];
}
export interface LabSource { ref: string; kind: string; title: string | null; material_id?: string | null; page_from?: number | null; page_to?: number | null; url?: string | null; license?: string | null }
export interface TopicLabRow {
  id: string; subject_id: string; topic_id: string; level: Level; language: string; outcome: 'model' | 'process' | 'none';
  title: string; reason: string | null; grounding: 'material' | 'general'; updated_at: string;
}
export interface TopicLab extends TopicLabRow { spec: LabSpec | null; sources: LabSource[]; level_match: string | null }
