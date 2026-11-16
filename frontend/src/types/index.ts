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
