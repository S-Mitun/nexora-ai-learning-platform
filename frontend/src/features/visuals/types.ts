/** Answers of the /visuals API (18R). */
import type { Level } from '../labs/engine/spec';
import type { CnnModel, Digit } from './engine/cnn';

export type Language = 'en' | 'ta' | 'te';
export interface CnnCard { test_accuracy: number; test_digits: number; learned_from: number; epochs: number; data: string; license: string; source: string; version: string }
export type CnnAnswer =
  | { installed: false; reason: 'missing' | 'broken' }
  | { installed: true; model: CnnModel; card: CnnCard; digits: Digit[] };

export interface VisualSource {
  ref: string; kind?: string | null; material_id: string | null; title?: string | null; url?: string | null; license?: string | null; source?: string | null;
  page_from: number | null; page_to: number | null; snippet?: string;
}
export interface Cell { text: string; quote: string; ref: string; origin: 'material' | 'open' }
export interface ComparisonRow { aspect: string; a: Cell | null; b: Cell | null }
export interface Comparison {
  id: string; subject_id: string | null; topic_id: string | null; kind: 'versus' | 'old_new'; a: string; b: string; level: Level; language: Language;
  rows: ComparisonRow[]; sources: VisualSource[]; level_match: string | null; created_at: string;
}
export interface DiagramPart { id: string; label: string; quote: string }
export interface DiagramLink { source: string; target: string; label: string; quote: string }
export interface TopicDiagram {
  id: string; subject_id: string; topic_id: string; kind: 'flow' | 'parts'; title: string; level: Level; article_level: Level; language: Language;
  code: string; parts: DiagramPart[]; links: DiagramLink[]; created_at: string;
}
export interface SavedVisual { id: string; visual_id: string; level: Level; example: string; formula: string | null; subject_id: string | null; topic_id: string | null; created_at: string }
