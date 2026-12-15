/** Shared Nexora types. */

export interface HealthResponse {
  status: string;
  service: string;
  version: string;
  environment: string;
  timestamp: string;
}

export interface ApiError {
  code: string;
  message: string;
  details?: unknown;
}

export type Language = 'en' | 'ta' | 'te';

export interface Identity {
  id: string;
  email: string | null;
  provider: string | null;
  providers: string[];
  aal: string | null;
}

export interface Profile {
  id: string;
  email: string | null;
  full_name: string | null;
  avatar_url: string | null;
  ui_language: Language;
  ai_language: Language;
  ai_level?: AiLevel;
  ai_mode?: AiMode;
  onboarding_completed: boolean;
  active_context_id: string | null;
  created_at: string;
  updated_at: string;
}

export interface MeResponse {
  identity: Identity;
  profile: Profile;
}

export interface MeWithContext extends MeResponse {
  active_context: {
    id: string;
    title: string;
    level_name: string | null;
    programme_name: string | null;
    department_name: string | null;
    term: number | null;
  } | null;
}

export interface CatalogLevel { code: string; name: string; kind: string; sort: number }
export interface CatalogCurriculum { id: string; code: string; level_code: string; name: string; kind: string; region: string | null }
export interface CatalogProgramme {
  id: string; code: string; level_code: string; name: string;
  term_kind: 'class' | 'semester' | 'year' | 'none'; term_min: number | null; term_max: number | null; streams: string[];
}
export interface CatalogDepartment { id: string; programme_id: string; curriculum_id: string | null; code: string; name: string }
export interface Catalog {
  levels: CatalogLevel[];
  curricula: CatalogCurriculum[];
  programmes: CatalogProgramme[];
  departments: CatalogDepartment[];
}
/** One subject of an official 2026-27 list (14R review): core subjects are pre-ticked, the rest are the student's choice. */
export interface CatalogSubject {
  id: string; name: string; code: string | null; kind: 'core' | 'language' | 'elective'; preselect: boolean;
  source_id: string | null;
  /** The class has an official syllabus for this subject (NCERT, Tamil Nadu SCERT): it is copied in at setup. */
  official?: boolean;
}
/** The official document a list was read from. */
export interface CatalogSource {
  id: string; title: string; url: string; academic_year: string | null; regulation: string | null;
  verified_on: string; note: string | null;
}
export interface CatalogSubjects { subjects: CatalogSubject[]; sources: CatalogSource[] }
/** A live lookup of an official subject list on the web: only names printed on the page it read. */
export interface SyllabusLookup {
  status: 'found' | 'not_found' | 'unavailable';
  subjects: { name: string; code: string }[];
  sources: { title: string; url: string; official: boolean }[];
  target: string;
}

export interface AcademicContext {
  id: string;
  title: string;
  level_code: string;
  level_name: string | null;
  curriculum_id: string | null;
  curriculum_name: string | null;
  programme_id: string | null;
  programme_name: string | null;
  term_kind: string | null;
  department_id: string | null;
  department_name: string | null;
  stream: string | null;
  term: number | null;
  institution: string | null;
  regulation?: string | null;
  is_active: boolean;
  archived_at: string | null;
  subject_count: number;
  created_at: string;
  updated_at: string;
}

export interface LearningPreferences {
  reading_notes: boolean;
  practice_assessment: boolean;
  interactive_visual: boolean;
}

export interface WorkspaceEvent {
  id: number;
  event_type: string;
  subject_id: string | null;
  subject_name: string | null;
  entity_type: string | null;
  entity_id: string | null;
  payload: Record<string, unknown>;
  occurred_at: string;
}

export interface WorkspaceSummary {
  events_total: number;
  events_7d: number;
  active_days_30: number;
  last_activity_at: string | null;
  daily: { day: string; events: number }[];
  by_type: { event_type: string; events: number }[];
  subjects: { id: string; name: string; events: number; last_activity_at: string | null }[];
}

export interface WorkspaceHome {
  context: AcademicContext;
  summary: WorkspaceSummary;
  recent_activity: WorkspaceEvent[];
  curriculum: { subject_id: string; name: string; has_syllabus: boolean; regulation: string | null; units: number;
    topics: number; completed: number; in_progress: number }[];
  other_contexts: { id: string; title: string; archived: boolean }[];
}

export interface ActivityPage {
  items: WorkspaceEvent[];
  next_before: number | null;
}

/** Contribution calendar: one year, or the last 53 weeks when `year` is null. Days are India time. */
export interface ActivityCalendar {
  from: string;
  to: string;
  year: number | null;
  daily: { day: string; events: number }[];
  groups: { group: string; events: number }[];
  years: number[];
}

// ---------------------------------------------------------------- 07R curriculum
export type TopicStatus = 'not_started' | 'in_progress' | 'completed';

export interface Subject {
  id: string;
  context_id: string;
  name: string;
  code: string | null;
  description: string | null;
  credits: number | null;
  color: string | null;
  position: number;
  archived_at: string | null;
  created_at: string;
}

export interface SubjectCoverage {
  subject_id: string;
  name: string;
  code: string | null;
  version_id: string | null;
  version_no: number | null;
  regulation: string | null;
  course_code: string | null;
  units: number;
  topics: number;
  completed: number;
  in_progress: number;
  outcomes: number;
}

export interface SyllabusVersion {
  id: string;
  subject_id: string;
  version_no: number;
  regulation: string | null;
  course_code: string | null;
  course_title: string | null;
  source: 'manual' | 'import' | 'import_ai' | 'official';
  source_filename: string | null;
  is_active: boolean;
  created_at: string;
  lecture?: number | null; tutorial?: number | null; practical?: number | null; credits?: number | null;
  theory_hours?: number | null; practical_hours?: number | null;
}

export type ResourceKind = 'textbook' | 'reference' | 'web' | 'tool';
export interface SyllabusResource { kind: ResourceKind; text: string; url: string | null }
/** Everything in a syllabus besides units/topics: credits, hours, objectives, labs, books, links, tools. */
export interface SyllabusExtras {
  lecture: number | null; tutorial: number | null; practical: number | null; credits: number | null;
  theory_hours: number | null; practical_hours: number | null;
  objectives: string[]; practicals: string[]; resources: SyllabusResource[];
}

export interface SyllabusTopicNode {
  id: string;
  title: string;
  position: number;
  status: TopicStatus;
  subtopics: { id: string; title: string; position: number }[];
}

export interface SyllabusUnitNode {
  id: string;
  number: number;
  title: string;
  hours: number | null;
  position: number;
  topics: SyllabusTopicNode[];
  completed: number;
  tools?: string[];
}

export interface SubjectDetail {
  subject: Subject;
  versions: SyllabusVersion[];
  syllabus: null | {
    version: SyllabusVersion;
    units: SyllabusUnitNode[];
    outcomes: { id: string; code: string; description: string; position: number; level?: string | null }[];
    topic_count: number;
    completed_count: number;
    objectives?: string[]; practicals?: string[]; resources?: SyllabusResource[];
  };
}

export interface ParsedTopic { title: string; subtopics: string[] }
export interface ParsedUnit { number: number | null; title: string; hours: number | null; topics: ParsedTopic[]; tools?: string[] }
export interface ParsedCourse extends Partial<SyllabusExtras> {
  course_code: string | null;
  course_title: string | null;
  regulation: string | null;
  units: ParsedUnit[];
  outcomes: { code: string; description: string; level?: string | null }[];
  warnings: string[];
  topic_count: number;
}

export interface PageReport { page: number; method: 'text' | 'ocr' | 'unreadable' | 'empty'; reason: 'shapes' | 'image' | null;
  confidence: number | null; engine?: 'sarvam' | 'tesseract' | 'rapidocr' | null; language?: string | null }

export interface ParseResponse {
  method: 'rules' | 'ai';
  regulation: string | null;
  context_regulation: string | null;
  source_filename: string | null;
  source_text: string;
  warnings: string[];
  pages?: PageReport[];
  courses: ParsedCourse[];
  suggestions: { course_index: number; subject_id: string | null; score: number;
    status: 'matched' | 'needs_confirmation' | 'unmatched'; reasons: string[]; warnings: string[] }[];
}

export interface CurriculumOverview {
  context: AcademicContext;
  regulation: string | null;
  subjects: SubjectCoverage[];
  totals: { subjects: number; with_syllabus: number; units: number; topics: number; completed: number; outcomes: number };
}

// ---------------------------------------------------------------- 08R materials
export type MaterialKind = 'pdf' | 'docx' | 'pptx' | 'doc' | 'ppt' | 'image' | 'txt';
export type MappingStatus = 'suggested' | 'verified' | 'rejected' | 'needs_review';

export interface MaterialVersion {
  id: string; material_id?: string; version_no: number; original_filename: string; mime: string;
  size_bytes: number; page_count: number | null; created_at: string; sha256?: string;
}

export interface Material {
  id: string; title: string; description: string | null; kind: MaterialKind;
  status: 'uploaded' | 'processing' | 'ready' | 'failed' | 'needs_conversion';
  relevance_status: string | null; language: string | null;
  relevance_reason?: string | null; relevance_score?: number | null;
  subject_id: string | null; subject_name: string | null;
  current_version: MaterialVersion | null; deleted_at: string | null; created_at: string; updated_at: string;
  mappings: Record<MappingStatus, number>; mapped: boolean; link_mode?: 'suggest' | 'manual';
}

export interface TopicMapping {
  id: string; material_id: string; topic_id: string; topic_title: string | null;
  unit_number: number | null; unit_title: string | null; subject_id: string | null; subject_name: string | null;
  syllabus_version_id: string; syllabus_version_no: number | null; material_version_id: string | null;
  location_kind: 'page' | 'slide' | 'whole'; location_from: number | null; location_to: number | null;
  method: 'manual' | 'automatic' | 'corrected'; confidence: number | null; status: MappingStatus;
  note: string | null; verified_at: string | null; updated_at: string; material_title?: string;
  reason?: string | null; strength?: LinkStrength | null; evidence?: LinkEvidence[];
}
/** How much of a topic a material's pages explain: teaches it · covers part of it · only mentions it. */
export type LinkStrength = 'teaches' | 'covers_part' | 'mentions';
export interface LinkEvidence { page: number; score: number; quote: string }
export interface LinkSuggestionSummary {
  status: 'done' | 'no_subject' | 'no_syllabus' | 'model_missing' | 'nothing_to_compare' | 'not_found';
  suggested?: number; updated?: number; withdrawn?: number; checked_by?: string; pages?: number; topics?: number;
}

export interface MaterialDetail {
  material: Material;
  versions: MaterialVersion[];
  mappings: TopicMapping[];
  history: { id: number; action: string; topic_id: string | null; before: unknown; after: unknown; created_at: string }[];
  warning?: string | null;
}

export interface MaterialsOverview {
  total: number; unmapped: number; no_subject: number; needs_review: number;
  subjects: { subject_id: string; name: string; materials: number; unmapped: number }[];
}

export interface TopicCoverage {
  version_id: string | null;
  topics: { topic_id: string; title: string; unit_number: number; unit_title: string; verified: number; pending: number;
    materials: { mapping_id: string; material_id: string; title: string; kind: MaterialKind; status: MappingStatus;
      location_kind: string; location_from: number | null; location_to: number | null }[] }[];
  summary: { topics: number; covered: number; missing: number; pending_review: number };
}

export interface SyllabusCompare {
  base: SyllabusVersion; target: SyllabusVersion;
  units_added: { number: number; title: string }[]; units_removed: { number: number; title: string }[];
  units_renamed: { number: number; from: string; to: string }[];
  topics_added: { unit: number; title: string }[]; topics_removed: { unit: number; title: string }[];
  topics_unchanged: number;
}

// ---------------------------------------------------------------- topic knowledge view
export interface TopicRef { id: string; title: string }
export interface TopicKnowledge {
  topic: { id: string; title: string; status: TopicStatus; is_subtopic: boolean };
  parent: TopicRef | null;
  subtopics: TopicRef[];
  unit: { id: string; number: number; title: string; hours: number | null; tools: string[]; topic_count: number };
  subject: { id: string; name: string; code: string | null };
  syllabus: { version_id: string; version_no: number; is_active: boolean; regulation: string | null; course_code: string | null };
  sequence: { previous: TopicRef | null; next: TopicRef | null; position: number; siblings: TopicRef[] };
  key_terms: string[];
  materials: { mapping_id: string; material_id: string; title: string | null; kind: MaterialKind | null;
    status: MappingStatus; method: string | null; confidence: number | null;
    location_kind: 'page' | 'slide' | 'document' | 'whole'; location_from: number | null; location_to: number | null;
    reason?: string | null; strength?: LinkStrength | null; evidence?: LinkEvidence[] }[];
  outcomes: { code: string; description: string; level: string | null; because: string[] }[];
  outcomes_basis: 'topic' | 'unit';
  practicals: { text: string; because: string[] }[];
  practicals_basis: 'topic' | 'unit';
  tools: string[];
  books: { kind: 'textbook' | 'reference'; text: string }[];
  web: { text: string; url: string | null }[];
  gaps: ('no_confirmed_material' | 'no_outcome_link')[];
  ai_explanation: null;
}

// ---------------------------------------------------------------- topic articles (core knowledge per topic)
export type ArticleLanguage = 'en-IN' | 'ta-IN' | 'te-IN' | 'hi-IN';
/** The four difficulty levels — a core concept used by every learning hub. */
export type ArticleLevel = 'easy' | 'moderate' | 'difficult' | 'advanced';
export const ARTICLE_LEVELS: ArticleLevel[] = ['easy', 'moderate', 'difficult', 'advanced'];
export interface ArticleBlock { title: string; markdown: string; sources: string[] }
export interface ArticleContent {
  summary: string;
  sections: (ArticleBlock & { key: string })[];
  parts: ArticleBlock[];
  key_terms: { term: string; definition: string; sources: string[] }[];
  worked_example: ArticleBlock | null;
  misconceptions: { mistake: string; correction: string }[];
  applications: string[];
  check_questions: { question: string; answer: string }[];
  from_your_materials: { source: string; takeaway: string }[];
  missing_subtopics: string[];
  /** 13R-K: cited sentences checked against their sources */
  faithfulness?: { claims: number; supported: number; removed: number; judged: number; judge: string };
}
export interface ArticleSource {
  id: string; kind: 'material' | 'wikipedia' | 'paper'; title: string; excerpt: string; published?: string; authors?: string[];
  material_id?: string; page?: number; page_to?: number | null; method?: string; confirmed?: boolean; linked?: boolean;
  url?: string; license?: string;
}
export interface TopicArticle {
  status: 'none' | 'generating' | 'ready' | 'failed';
  language: ArticleLanguage;
  level?: ArticleLevel;
  content?: ArticleContent | null;
  sources?: ArticleSource[];
  models?: { writer?: string; model?: string; note?: string; translator?: string; depth?: 'quick' | 'deep' | 'compact'; deepening?: boolean; deep_error?: string; checking?: boolean; update_error?: string; thinking?: string;
    level_check?: { label?: ArticleLevel; confidence?: number; wanted?: ArticleLevel; rewritten?: boolean; status?: string } };
  generated_at?: string | null;
  error?: string | null;
  stale?: boolean;
}
export interface TopicAnswer {
  answer: string; grounded: boolean; blocked: boolean;
  sources: { id: string; kind: 'material' | 'article'; title: string; page?: number | null; material_id?: string | null; confirmed?: boolean | null }[];
}

/* ---------------------------------------------------------------- 09R document understanding */
export type ElementKind = 'heading' | 'paragraph' | 'list_item' | 'table' | 'figure' | 'notes';
export interface DocumentElement {
  page_no: number; seq: number; kind: ElementKind; text: string; heading_level: number | null;
  bbox: [number, number, number, number] | null; section_path: string[];
}
export interface DocumentPageInfo {
  page_no: number; method: 'text' | 'ocr' | 'slide' | 'paragraphs'; engine: string | null; language: string | null;
  mixed_script: boolean; ocr_confidence: number | null; ocr_quality: 'clear' | 'partly' | 'poorly' | null;
  keyphrases: string[]; level: ArticleLevel | null; level_confidence: number | null; flagged: boolean;
}
export interface DocumentSummary {
  page_count: number; element_count: number; element_kinds: Partial<Record<ElementKind, number>>;
  outline: { title: string; level: number; page: number }[]; outline_source: 'bookmarks' | 'headings' | 'slide titles' | 'none';
  keyphrases: string[]; language: string | null; languages: Record<string, number>; mixed_script_pages: number;
  level: { label: ArticleLevel; confidence: number; probabilities: Record<ArticleLevel, number>; model?: string | null } | null;
  level_model: 'trained' | 'missing';
  ocr: { pages: number; engines: Record<string, number>; confidence: number | null; quality: 'clear' | 'partly' | 'poorly' | null };
  furniture_removed: number; screening?: { by: 'prompt-guard' | 'phrases'; flagged_pages: number[] };
  language_checked_by?: { service: string; language: string; script?: string | null }; notes?: string[];
}
export interface DocumentReading {
  status: 'not_readable' | 'not_read' | 'reading' | 'ready' | 'failed';
  material_status: string; kind: string; version_id?: string; error?: string | null;
  analysed_at?: string | null; summary: DocumentSummary | null; pages: DocumentPageInfo[];
  /** 11R: passages of this version and how many can already be found by meaning */
  search?: { passages: number; searchable: number };
}
export interface DocumentPage { page: DocumentPageInfo & { text: string }; elements: DocumentElement[] }

// ---------------------------------------------------------------------------------------------- 13R assistant
export type AiLevel = 'simple' | 'detailed' | 'technical' | 'exam';
/** The tutor's two modes, one per section. syllabus: official books and open references (Section 1) ·
 *  notes: the student's own files, with the page (Section 2). */
export type AiMode = 'syllabus' | 'notes';
export type Grounding = 'materials' | 'mixed' | 'general' | 'none' | 'blocked' | 'error';

export interface ChatSource {
  ref: string; material_id: string | null; title: string | null; kind: string | null; page_from: number | null;
  page_to: number | null; snippet: string; cited: boolean;
  /** 13R-K open references (kind "open": Wikipedia / arXiv) and web pages (kind "web", source = site) */
  url?: string; license?: string; source?: string;
}
export interface Chat {
  id: string; context_id: string; title: string; mode: AiMode; level: AiLevel; language: Language;
  subject_id: string | null; topic_id: string | null; material_ids: string[]; created_at: string; updated_at: string;
}
export interface ChatMessageRow {
  id: string; session_id?: string; role: 'user' | 'assistant'; content: string; grounding: Grounding | null;
  evidence: 'strong' | 'some' | 'none' | null; scope: string | null; question: string | null; sources: ChatSource[];
  created_at: string;
  /** up to three likely next questions (14R review) */
  related?: string[];
  /** the student pressed Stop: this is what was written until then */
  stopped?: boolean;
  /** what this answer was asked with (13R clarity): searched scope, mode, language, level */
  asked_with?: {
    mode: AiMode; level: AiLevel; language: Language; subject_id: string | null; topic_id: string | null;
    material_ids: string[]; scope: string | null; tried: string[]; widened: boolean;
    /** U5: this is the saved answer to the same question over the same pages, first written then */
    reused_at?: string;
  } | null;
}

// ---------------------------------------------------------------------------------------------- 14R notes
export type NoteKind = 'mine' | 'quick' | 'ai' | 'answer';
export type NoteFormat = 'detailed' | 'revision' | 'summary' | 'glossary' | 'formulas' | 'comparison' | 'examples';
export interface NoteListItem {
  id: string; context_id: string; subject_id: string | null; topic_id: string | null; title: string; kind: NoteKind;
  format: NoteFormat | null; language: Language; pinned: boolean; created_at: string; updated_at: string; snippet: string;
  /** Only in search results: matched the words, the meaning, or both (14R). */
  match?: 'both' | 'words' | 'meaning';
}
export interface Note extends Omit<NoteListItem, 'snippet'> { body: string; sources: ChatSource[] }
export interface NotesOverview {
  total: number; ai: number; mine: number; last_at: string | null;
  subjects: { subject_id: string | null; notes: number; last_at: string | null }[];
}
export interface NoteVersion { id: string; note_id: string; title: string; body: string; created_at: string }

// ----------------------------------------------------------------- 15R Practice & assessment
export type PracticeLevel = 'easy' | 'moderate' | 'difficult' | 'advanced';
export type QuestionType = 'single' | 'multi' | 'true_false' | 'fill_blank' | 'matching' | 'ordering' | 'numerical' | 'short' | 'long';
export interface PracticeChoice { id: string; text: string }
export interface PracticeSource {
  ref: string; kind?: string | null; material_id: string | null; title: string | null; url?: string | null;
  license?: string | null; page_from: number | null; page_to: number | null; snippet?: string;
}
export interface PracticeQuestion {
  id: string;
  type: QuestionType;
  level: PracticeLevel;
  bloom: string;
  stem: string;
  data: { options?: PracticeChoice[]; left?: PracticeChoice[]; right?: PracticeChoice[]; items?: PracticeChoice[]; unit?: string; words?: number };
  grounding: 'material' | 'general';
  sources: PracticeSource[];
  subject_id: string | null;
  unit_id: string | null;
  topic_id: string | null;
  language: string;
  created_at: string;
  reported?: boolean;
  // only after the test is submitted (or in the bank once answered)
  answer?: { correct?: string[]; value?: boolean | number; accepted?: string[]; pairs?: Record<string, string>;
    order?: string[]; tolerance?: number; model?: string; rubric?: { point: string; marks: number }[]; evidence?: string };
  explanation?: string;
  state?: 'unanswered' | 'wrong' | 'right';
  tries?: number;
  your_answer?: unknown;
  times_wrong?: number;
  feedback?: AnswerFeedback;
}
export interface AnswerFeedback {
  points?: { point: string; marks: number; awarded: number; quote: string }[];
  feedback?: string; missed?: string[]; wrong?: string[]; note?: string;
}
export type ReportReason = 'wrong_key' | 'unclear' | 'not_in_syllabus' | 'other';
export interface PracticeAnswer {
  response: unknown;
  /** 'page': the page was shown first, so the answer counts as given with help. */
  help?: 'none' | 'page';
  sure?: number | null;
  seconds?: number | null;
  score?: number | null;
  correct?: boolean | null;
  graded_by?: 'pending' | 'auto' | 'ai';
  feedback?: AnswerFeedback;
}
export interface PracticeSetSummary {
  id: string; title: string; scope: 'topic' | 'unit' | 'subject' | 'mistakes' | 'bank'; level: PracticeLevel;
  status: 'ready' | 'submitted'; subject_id: string | null; unit_id: string | null; topic_id: string | null;
  time_limit_s: number | null; started_at: string | null; submitted_at: string | null; score: number | null;
  max_score: number | null; created_at: string; count: number; answered: number; deadline: string | null;
}
export interface TopicResult {
  topic_id: string; title: string; asked: number; accuracy: number; status: TopicStatus;
  suggestion: TopicStatus | null;
}
export interface PracticeSetFull {
  set: PracticeSetSummary;
  questions: PracticeQuestion[];
  answers: Record<string, PracticeAnswer>;
  topics?: TopicResult[];
  pending?: number;
  made?: { new: number; reused: number; asked: number; rejected: Record<string, number>; grounding: 'material' | 'general';
    level_match: 'exact' | 'nearest' | 'unknown' };
}
export interface PracticeOverview {
  unfinished: PracticeSetSummary[];
  recent: PracticeSetSummary[];
  subjects: { subject_id: string; name: string; answered: number; correct: number; accuracy: number | null;
    ability: number | null; suggested_level: PracticeLevel; personal: boolean }[];
  bank: { total: number; unanswered: number };
  mistakes: number;
}
export interface MistakeGroup { key: string; title?: string; asked: number; wrong: number; accuracy: number }
export interface MistakeReport {
  answered: number;
  wrong: PracticeQuestion[];
  often_missed: PracticeQuestion[];
  by_topic: MistakeGroup[];
  by_type: MistakeGroup[];
  by_level: MistakeGroup[];
}

// ----------------------------------------------------------------- 16R Revision (flashcards, FSRS)
export type RevisionRating = 'again' | 'hard' | 'good' | 'easy';
export type RevisionStage = 'new' | 'learning' | 'review' | 'relearning';
export interface RevisionSource {
  ref?: string; kind?: string | null; material_id?: string | null; note_id?: string | null; title?: string | null;
  url?: string | null; license?: string | null; source?: string | null; page_from?: number | null; page_to?: number | null;
  snippet?: string;
}
export interface RevisionCard {
  id: string; subject_id: string | null; topic_id: string | null; note_id: string | null;
  origin: 'ai' | 'mine'; grounding: 'material' | 'note' | 'general' | 'mine'; level: PracticeLevel;
  kind: 'definition' | 'concept' | 'mechanism' | 'proof' | 'custom'; front: string; back: string;
  sources: RevisionSource[]; language: 'en' | 'ta' | 'te'; due: string; last_review: string | null; reps: number;
  lapses: number; suspended: boolean; created_at: string; stage: RevisionStage; stability_days: number | null;
  difficulty: number | null; recall: number | null; difficult: boolean;
  /** 1: from the syllabus sources · 2: from the student's files or written by the student */
  section?: 1 | 2;
  preview?: Record<RevisionRating, number>;
}
export interface RevisionSettings {
  reminders_enabled: boolean; reminder_time: string; timezone: string; new_per_day: number; retention: number;
}
export interface RevisionCollection {
  subject_id: string | null; name: string; total: number; due: number; new: number; difficult: number;
  topics: { topic_id: string; title: string; total: number; due: number }[];
}
export interface RevisionOverview {
  counts: { total: number; due: number; new_waiting: number; new_today: number; learning: number; review: number;
    suspended: number; difficult: number; mature: number; reviewed_today: number };
  next_due: string | null; streak: number; collections: RevisionCollection[]; settings: RevisionSettings;
}
export interface RevisionReview {
  id: string; card_id: string; rating: 1 | 2 | 3 | 4; state_before: number; state_after: number; retrievability: number | null;
  interval_s: number; duration_ms: number | null; reviewed_at: string; front: string; subject_id: string | null;
}
export interface RevisionStats {
  days: number; reviews: number; retention: number | null; target: number; average_recall: number | null;
  ratings: Record<RevisionRating, number>;
  daily: { date: string; reviews: number; again: number; retention: number | null }[];
  forecast: { date: string; due: number }[];
  stages: Partial<Record<RevisionStage, number>>; mature: number;
  subjects: { subject_id: string; name: string; checked: number; retention: number }[];
}
export interface RevisionMade {
  cards: RevisionCard[];
  made: { new: number; already_had: number; rejected: Record<string, number>; grounding?: 'material' | 'general'; level_match?: string };
}
