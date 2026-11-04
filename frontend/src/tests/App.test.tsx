import { render, screen, waitFor } from '@testing-library/react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import App from '../App';
import * as api from '../services/api';

describe('Nexora Application Shell', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
  });

  it('renders application shell with Nexora branding', async () => {
    vi.spyOn(api, 'getHealthStatus').mockResolvedValue({
      data: {
        status: 'healthy',
        service: 'Nexora API',
        version: '0.1.0',
        environment: 'development',
        timestamp: '2026-11-05T00:00:00Z',
      },
      latencyMs: 12,
    });

    render(<App />);
    expect(screen.getByText('NEXORA')).toBeInTheDocument();
    await waitFor(() => {
      expect(
        screen.getByText('AI-Powered Personalized Learning & Knowledge Workspace')
      ).toBeInTheDocument();
    });
  });

  it('displays connected state when backend responds', async () => {
    vi.spyOn(api, 'getHealthStatus').mockResolvedValue({
      data: {
        status: 'healthy',
        service: 'Nexora API',
        version: '0.1.0',
        environment: 'development',
        timestamp: '2026-11-05T00:00:00Z',
      },
      latencyMs: 15,
    });

    render(<App />);

    await waitFor(() => {
      expect(screen.getByTestId('status-connected')).toBeInTheDocument();
    });

    expect(screen.getByText(/Backend Online/i)).toBeInTheDocument();
    expect(screen.getByText('v0.1.0')).toBeInTheDocument();
  });

  it('displays unavailable state when backend is unreachable', async () => {
    vi.spyOn(api, 'getHealthStatus').mockRejectedValue(
      new api.ApiException({
        code: 'NETWORK_ERROR',
        message: 'Connection refused on port 8000',
      })
    );

    render(<App />);

    await waitFor(() => {
      expect(screen.getByTestId('status-unavailable')).toBeInTheDocument();
    });

    expect(screen.getByText('Backend Unavailable')).toBeInTheDocument();
    expect(screen.getByText('Connection refused on port 8000')).toBeInTheDocument();
  });
});
