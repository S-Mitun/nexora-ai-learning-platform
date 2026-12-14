/** Typed client for the Nexora FastAPI backend. Injects the current user's access token. */

import type { ApiError, HealthResponse } from '../types';

const API_BASE_URL = import.meta.env.VITE_API_BASE_URL || '';

type TokenProvider = () => Promise<string | null>;
let tokenProvider: TokenProvider = async () => null;

export function setTokenProvider(provider: TokenProvider): void {
  tokenProvider = provider;
}

export class ApiException extends Error {
  public code: string;
  public status: number;
  public details?: unknown;

  constructor(error: ApiError, status = 0) {
    super(error.message);
    this.name = 'ApiException';
    this.code = error.code;
    this.status = status;
    this.details = error.details;
  }
}

export async function apiFetch<T>(path: string, init: RequestInit = {}): Promise<T> {
  const headers = new Headers(init.headers);
  headers.set('Accept', 'application/json');
  if (init.body && !(init.body instanceof FormData) && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json');
  }
  const token = await tokenProvider();
  if (token) headers.set('Authorization', `Bearer ${token}`);

  let response: Response;
  try {
    response = await fetch(`${API_BASE_URL}/api/v1${path}`, { ...init, headers });
  } catch {
    throw new ApiException({ code: 'NETWORK_ERROR', message: 'Cannot reach the Nexora server.' });
  }
  if (!response.ok) {
    let error: ApiError = { code: `HTTP_${response.status}`, message: response.statusText || 'Request failed' };
    try {
      const body = await response.json();
      if (body?.error) error = body.error;
    } catch {
      /* non-JSON error body */
    }
    throw new ApiException(error, response.status);
  }
  if (response.status === 204) return undefined as T;
  return (await response.json()) as T;
}

export interface StreamEvent { event: string; data: unknown }

/** POST JSON and read a Server-Sent Events reply (the assistant's answer as it is written). Errors before the stream
 *  starts use the same envelope as apiFetch; `signal` stops reading (the "Stop" button). */
export async function apiStream(path: string, body: unknown, onEvent: (e: StreamEvent) => void,
                                signal?: AbortSignal): Promise<void> {
  const headers = new Headers({ 'Content-Type': 'application/json', Accept: 'text/event-stream' });
  const token = await tokenProvider();
  if (token) headers.set('Authorization', `Bearer ${token}`);
  let response: Response;
  try {
    response = await fetch(`${API_BASE_URL}/api/v1${path}`, { method: 'POST', headers, body: JSON.stringify(body), signal });
  } catch (err) {
    if ((err as Error).name === 'AbortError') return;
    throw new ApiException({ code: 'NETWORK_ERROR', message: 'Cannot reach the Nexora server.' });
  }
  if (!response.ok || !response.body) {
    let error: ApiError = { code: `HTTP_${response.status}`, message: response.statusText || 'Request failed' };
    try {
      const data = await response.json();
      if (data?.error) error = data.error;
    } catch {
      /* non-JSON error body */
    }
    throw new ApiException(error, response.status);
  }
  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let buffer = '';
  const emit = (block: string) => {
    let event = 'message';
    const data: string[] = [];
    for (const line of block.split('\n')) {
      if (line.startsWith('event:')) event = line.slice(6).trim();
      else if (line.startsWith('data:')) data.push(line.slice(5).trimStart());
    }
    if (!data.length) return;
    try {
      onEvent({ event, data: JSON.parse(data.join('\n')) });
    } catch {
      /* a malformed event is skipped */
    }
  };
  try {
    for (;;) {
      const { value, done } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true }).replace(/\r\n/g, '\n');
      let cut: number;
      while ((cut = buffer.indexOf('\n\n')) >= 0) {
        emit(buffer.slice(0, cut));
        buffer = buffer.slice(cut + 2);
      }
    }
    if (buffer.trim()) emit(buffer);
  } catch (err) {
    if ((err as Error).name !== 'AbortError') throw err;
  }
}

/** POST JSON and receive a binary body (e.g. audio from /ai/speak). Errors use the same envelope as apiFetch. */
export async function apiBlob(path: string, body: unknown): Promise<Blob> {
  const headers = new Headers({ 'Content-Type': 'application/json' });
  const token = await tokenProvider();
  if (token) headers.set('Authorization', `Bearer ${token}`);
  let response: Response;
  try {
    response = await fetch(`${API_BASE_URL}/api/v1${path}`, { method: 'POST', headers, body: JSON.stringify(body) });
  } catch {
    throw new ApiException({ code: 'NETWORK_ERROR', message: 'Cannot reach the Nexora server.' });
  }
  if (!response.ok) {
    let error: ApiError = { code: `HTTP_${response.status}`, message: response.statusText || 'Request failed' };
    try {
      const data = await response.json();
      if (data?.error) error = data.error;
    } catch {
      /* non-JSON error body */
    }
    throw new ApiException(error, response.status);
  }
  return response.blob();
}

/** GET a file (e.g. the ZIP of "Download my data"). Errors use the same envelope as apiFetch. */
export async function apiFile(path: string): Promise<{ blob: Blob; name: string | null }> {
  const headers = new Headers();
  const token = await tokenProvider();
  if (token) headers.set('Authorization', `Bearer ${token}`);
  let response: Response;
  try {
    response = await fetch(`${API_BASE_URL}/api/v1${path}`, { headers });
  } catch {
    throw new ApiException({ code: 'NETWORK_ERROR', message: 'Cannot reach the Nexora server.' });
  }
  if (!response.ok) {
    let error: ApiError = { code: `HTTP_${response.status}`, message: response.statusText || 'Request failed' };
    try {
      const body = await response.json();
      if (body?.error) error = body.error;
    } catch {
      /* non-JSON error body */
    }
    throw new ApiException(error, response.status);
  }
  const name = /filename="([^"]+)"/.exec(response.headers.get('Content-Disposition') ?? '')?.[1] ?? null;
  return { blob: await response.blob(), name };
}

export const api = {
  get: <T>(path: string) => apiFetch<T>(path),
  post: <T>(path: string, body?: unknown) =>
    apiFetch<T>(path, { method: 'POST', body: body === undefined ? undefined : JSON.stringify(body) }),
  patch: <T>(path: string, body: unknown) => apiFetch<T>(path, { method: 'PATCH', body: JSON.stringify(body) }),
  put: <T>(path: string, body: unknown) => apiFetch<T>(path, { method: 'PUT', body: JSON.stringify(body) }),
  del: <T>(path: string, body?: unknown) =>
    apiFetch<T>(path, { method: 'DELETE', body: body === undefined ? undefined : JSON.stringify(body) }),
};

export async function getHealthStatus(): Promise<{ data: HealthResponse; latencyMs: number }> {
  const start = performance.now();
  const data = await apiFetch<HealthResponse>('/health');
  return { data, latencyMs: Math.round(performance.now() - start) };
}

/**
 * Multipart upload with progress (fetch cannot report upload progress). Uses the same auth and
 * error envelope as apiFetch.
 */
export async function uploadWithProgress<T>(path: string, form: FormData, onProgress?: (fraction: number) => void): Promise<T> {
  const token = await tokenProvider();
  return new Promise<T>((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open('POST', `${API_BASE_URL}/api/v1${path}`);
    xhr.setRequestHeader('Accept', 'application/json');
    if (token) xhr.setRequestHeader('Authorization', `Bearer ${token}`);
    xhr.upload.onprogress = (e) => {
      if (e.lengthComputable && onProgress) onProgress(e.loaded / e.total);
    };
    xhr.onerror = () => reject(new ApiException({ code: 'NETWORK_ERROR', message: 'Cannot reach the Nexora server.' }));
    xhr.onload = () => {
      let body: unknown = null;
      try {
        body = xhr.responseText ? JSON.parse(xhr.responseText) : null;
      } catch {
        body = null;
      }
      if (xhr.status >= 200 && xhr.status < 300) resolve(body as T);
      else {
        const err = (body as { error?: ApiError } | null)?.error ?? { code: `HTTP_${xhr.status}`, message: 'Upload failed' };
        reject(new ApiException(err, xhr.status));
      }
    };
    xhr.send(form);
  });
}
