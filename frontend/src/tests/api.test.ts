import { describe, it, expect, vi, beforeEach } from 'vitest';
import { getHealthStatus, ApiException } from '../services/api';

describe('Centralized API Client', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
  });

  it('successfully fetches and parses health response', async () => {
    const mockHealth = {
      status: 'healthy',
      service: 'Nexora API',
      version: '0.1.0',
      environment: 'development',
      timestamp: '2026-11-05T00:00:00Z',
    };

    global.fetch = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => mockHealth,
    } as Response);

    const result = await getHealthStatus();
    expect(result.data.status).toBe('healthy');
    expect(result.data.service).toBe('Nexora API');
    expect(result.latencyMs).toBeGreaterThanOrEqual(0);
  });

  it('throws ApiException with NETWORK_ERROR on fetch failure', async () => {
    global.fetch = vi.fn().mockRejectedValue(new Error('Failed to fetch'));

    await expect(getHealthStatus()).rejects.toThrow(ApiException);
    await expect(getHealthStatus()).rejects.toMatchObject({
      code: 'NETWORK_ERROR',
    });
  });
});

