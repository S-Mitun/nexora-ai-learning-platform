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
export interface CatalogDepartment { id: string; programme_id: string; code: string; name: string }
export interface Catalog {
  levels: CatalogLevel[];
  curricula: CatalogCurriculum[];
  programmes: CatalogProgramme[];
  departments: CatalogDepartment[];
}
export interface CatalogSubject {
  id: string; programme_id: string; department_id: string | null; stream: string | null;
  term_from: number | null; term_to: number | null; name: string; code: string | null;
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
  other_contexts: { id: string; title: string; archived: boolean }[];
}

export interface ActivityPage {
  items: WorkspaceEvent[];
  next_before: number | null;
}
