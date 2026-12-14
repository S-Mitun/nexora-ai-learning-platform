/** Mind maps and topic links (19R). Mirrors backend/app/maps and backend/app/api/v1/maps.py. */
export type MapLevel = 'easy' | 'moderate' | 'difficult' | 'advanced';
export type EdgeKind = 'prerequisite' | 'part_of' | 'example_of' | 'contrasts_with' | 'related' | 'comes_up_in' | 'research';
export type NodeType = 'subject' | 'unit' | 'topic' | 'concept' | 'paper' | 'own';
export type Origin = 'syllabus' | 'phrase' | 'ai' | 'mine' | 'research';
export type Confidence = 'low' | 'medium' | 'high';

/** The exact words that prove an AI idea or link, and where they are. */
export interface Proof {
  quote: string;
  chunk_ids: string[];
  title?: string | null;
  material_id?: string | null;
  page_from?: number | null;
  page_to?: number | null;
  url?: string | null;
  license?: string | null;
}

export interface MapNode {
  id: string;
  label: string;
  type: NodeType;
  origin: Origin;
  ref_id?: string;
  number?: number | null;
  note?: string;
  url?: string;
  x?: number;
  y?: number;
  evidence?: Proof[];
}

/** Read as "source kind target"; a prerequisite means "learn source before target". */
export interface MapEdge {
  id: string;
  source: string;
  target: string;
  kind: EdgeKind;
  origin: Origin;
  confidence?: Confidence;
  evidence?: Proof[];
}

export interface MapGraph { nodes: MapNode[]; edges: MapEdge[] }

export interface MapHead {
  id: string;
  subject_id: string | null;
  unit_id: string | null;
  topic_id: string | null;
  copied_from: string | null;
  scope: 'topic' | 'unit' | 'subject' | 'free';
  origin: 'ai' | 'mine';
  grounding: 'material' | 'general' | 'syllabus' | 'mine';
  level: MapLevel;
  title: string;
  node_count: number;
  edge_count: number;
  rev: number;
  created_at: string;
  updated_at: string;
}

export interface MapReport {
  ai?: 'used' | 'not_used' | 'not_configured' | 'no_passages';
  passages?: number;
  asked?: number;
  kept?: number;
  rejected?: Record<string, number>;
  level_match?: 'exact' | 'nearest' | 'unknown';
}

export interface ConceptMap extends MapHead { graph: MapGraph; report: MapReport }

export interface MapVersion { rev: number; title: string; saved_at: string }

export interface TopicLink {
  topic_id: string;
  needs_topic_id: string;
  topic: string;
  needs: string;
  unit: number | null;
  needs_unit: number | null;
  basis: 'order' | 'shared_words' | 'quote' | 'quote_and_order' | 'student';
  confidence: Confidence;
  shared: string | null;
  evidence: Proof[] | null;
  status: 'suggested' | 'confirmed' | 'removed';
}

export interface TopicLinks {
  subject: { id: string; name: string; has_syllabus: boolean };
  topics: { id: string; title: string; unit: number | null; unit_title: string | null }[];
  links: TopicLink[];
  labels: { total: number; here: number; needed: number; confirm?: number; remove?: number; reverse?: number };
}

export interface ConceptInfo {
  topic: { id: string; title: string; subject_id: string | null } | null;
  explanation: null | {
    text: string; from: 'definition' | 'part' | 'summary'; level: string; language: string;
    sources: { id: string; title: string | null; material_id: string | null; page: number | null; url: string | null }[];
  };
  has_article: boolean;
  notes: { id: string; title: string }[];
  pages: { material_id: string; title: string | null; page_from: number | null; page_to: number | null; confirmed: boolean }[];
  practice_questions: number;
  revision_cards: number;
}

export interface Expansion {
  nodes: MapNode[];
  /** "@" stands for the node that was expanded. */
  edges: (Omit<MapEdge, 'id'>)[];
}
