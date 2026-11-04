/**
 * Nexora Shared TypeScript Type Definitions
 */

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
  details?: unknown[];
}

export type ConnectionStatus = 'loading' | 'connected' | 'unavailable';

