/**
 * Centralized API Client Module for Nexora
 */

import { HealthResponse, ApiError } from '../types';

const API_BASE_URL = import.meta.env.VITE_API_BASE_URL || '';

export class ApiException extends Error {
  public code: string;
  public details?: unknown[];

  constructor(error: ApiError) {
    super(error.message);
    this.name = 'ApiException';
    this.code = error.code;
    this.details = error.details;
  }
}

/**
 * Perform a type-safe HTTP GET request to the health endpoint.
 */
export async function getHealthStatus(): Promise<{ data: HealthResponse; latencyMs: number }> {
  const startTime = performance.now();
  const endpoint = `${API_BASE_URL}/api/v1/health`;

  try {
    const response = await fetch(endpoint, {
      method: 'GET',
      headers: {
        'Accept': 'application/json',
      },
    });

    const endTime = performance.now();
    const latencyMs = Math.round(endTime - startTime);

    if (!response.ok) {
      let errData: ApiError = {
        code: `HTTP_${response.status}`,
        message: `API returned HTTP ${response.status}: ${response.statusText}`,
      };
      try {
        const body = await response.json();
        if (body.error) {
          errData = body.error;
        }
      } catch {
        // Fall back to default error text
      }
      throw new ApiException(errData);
    }

    const data: HealthResponse = await response.json();
    return { data, latencyMs };
  } catch (error) {
    if (error instanceof ApiException) {
      throw error;
    }

    // Network connection refused or offline
    throw new ApiException({
      code: 'NETWORK_ERROR',
      message: error instanceof Error ? error.message : 'Unable to connect to Nexora backend service.',
    });
  }
}

