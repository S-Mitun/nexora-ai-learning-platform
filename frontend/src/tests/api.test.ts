import { afterEach, describe, expect, it, vi } from 'vitest';
import { ApiException, apiFetch, setTokenProvider } from '../lib/api';

describe('API client', () => {
  afterEach(() => {
    vi.restoreAllMocks();
    setTokenProvider(async () => null);
  });

  it('sends the current access token and parses JSON', async () => {
    setTokenProvider(async () => 'token-123');
    const fetchMock = vi.fn().mockResolvedValue(new Response(JSON.stringify({ ok: true }), { status: 200 }));
    vi.stubGlobal('fetch', fetchMock);
    const data = await apiFetch<{ ok: boolean }>('/users/me');
    expect(data.ok).toBe(true);
    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toBe('/api/v1/users/me');
    expect((init.headers as Headers).get('Authorization')).toBe('Bearer token-123');
  });

  it('omits Authorization when signed out', async () => {
    const fetchMock = vi.fn().mockResolvedValue(new Response('{}', { status: 200 }));
    vi.stubGlobal('fetch', fetchMock);
    await apiFetch('/health');
    expect((fetchMock.mock.calls[0][1].headers as Headers).has('Authorization')).toBe(false);
  });

  it('maps the backend error envelope', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response(
      JSON.stringify({ error: { code: 'UNAUTHORIZED', message: 'Authentication required.' } }), { status: 401 },
    )));
    await expect(apiFetch('/users/me')).rejects.toMatchObject({ code: 'UNAUTHORIZED', status: 401 });
  });

  it('reports network failures distinctly', async () => {
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new TypeError('Failed to fetch')));
    const err = (await apiFetch("/health").catch((e: unknown) => e)) as ApiException;
    expect(err).toBeInstanceOf(ApiException);
    expect(err.code).toBe('NETWORK_ERROR');
  });
});
