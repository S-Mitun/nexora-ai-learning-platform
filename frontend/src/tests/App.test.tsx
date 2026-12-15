import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import App from '../App';
import * as api from '../services/api';

describe('Nexora Application Shell', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
    const saved = new Map<string, string>();
    vi.stubGlobal('localStorage', {
      getItem: (key: string) => saved.get(key) ?? null,
      setItem: (key: string, value: string) => saved.set(key, value),
    });
  });

  afterEach(() => { vi.unstubAllGlobals(); });

  it('restores the selected mode and only checks health in the workspace', async () => {
    const health = vi.spyOn(api, 'getHealthStatus').mockRejectedValue(new Error('Offline'));
    const first = render(<App />);
    await screen.findByTestId('status-unavailable');
    fireEvent.click(screen.getByText('Kids Mode'));
    first.unmount();

    render(<App />);
    expect(screen.getByRole('heading', { name: 'Welcome to Nexora Kids' })).toBeInTheDocument();
    expect(health).toHaveBeenCalledTimes(1);
    fireEvent.click(screen.getByLabelText('Pause animations'));
    expect(screen.getByLabelText('Play animations')).toBeInTheDocument();
    fireEvent.click(screen.getByText('Back to Nexora'));
    await screen.findByTestId('status-unavailable');
    expect(health).toHaveBeenCalledTimes(2);
    expect(localStorage.getItem('nexora.kidsMode')).toBe('false');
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
