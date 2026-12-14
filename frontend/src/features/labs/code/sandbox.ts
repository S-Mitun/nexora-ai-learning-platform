/** A Web Worker with a time limit and a stop button. Stopping ends the worker for good; the next call starts a new one,
 *  so a program that never ends cannot hold the page. */

export type SandboxCode = 'timeout' | 'stopped' | 'load' | 'crash';
export class SandboxError extends Error {
  constructor(public code: SandboxCode, public detail = '') { super(detail || code); this.name = 'SandboxError'; }
}
/** What every worker here answers: first `ready` (or `failed`), then one `done` or `error` per call. */
export type Reply = { type: 'ready' } | { type: 'failed'; message: string } | { type: 'done'; id: number; value: unknown } | { type: 'error'; id: number; message: string };
export interface WorkerLike { postMessage: (m: unknown) => void; terminate: () => void; onmessage: ((e: MessageEvent<Reply>) => void) | null; onerror: ((e: ErrorEvent) => void) | null }

const LOAD_LIMIT = 90_000; // Python is 13 MB the first time

export class Sandbox {
  private worker: WorkerLike | null = null;
  private ready: Promise<void> | null = null;
  private failLoad: ((e: SandboxError) => void) | null = null;
  private calls = new Map<number, { resolve: (v: unknown) => void; reject: (e: SandboxError) => void; timer: ReturnType<typeof setTimeout> | null }>();
  private next = 1;
  /** How many workers were started: a caller that keeps state in the worker sees here that it must restore it. */
  starts = 0;

  constructor(private make: () => WorkerLike) {}

  load(): Promise<void> {
    if (this.ready) return this.ready;
    const worker = this.make();
    this.worker = worker;
    this.starts += 1;
    this.ready = new Promise<void>((resolve, reject) => {
      this.failLoad = reject;
      const timer = setTimeout(() => this.end('load'), LOAD_LIMIT);
      worker.onerror = (e) => this.end(this.failLoad ? 'load' : 'crash', e.message);
      worker.onmessage = ({ data }) => {
        if (data.type === 'ready') { clearTimeout(timer); this.failLoad = null; resolve(); return; }
        if (data.type === 'failed') { clearTimeout(timer); this.end('load', data.message); return; }
        const call = this.calls.get(data.id);
        if (!call) return;
        this.calls.delete(data.id);
        if (call.timer) clearTimeout(call.timer);
        if (data.type === 'done') call.resolve(data.value); else call.reject(new SandboxError('crash', data.message));
      };
    });
    this.ready.catch(() => undefined); // every caller awaits it too; this only keeps the browser from warning twice
    return this.ready;
  }

  /** Sends one job. The limit counts running time only, never the first download. */
  async call<T>(message: Record<string, unknown>, limit: number): Promise<T> {
    await this.load();
    const id = this.next;
    this.next += 1;
    return new Promise<T>((resolve, reject) => {
      this.calls.set(id, { resolve: resolve as (v: unknown) => void, reject, timer: setTimeout(() => this.end('timeout'), limit) });
      this.worker!.postMessage({ ...message, id });
    });
  }

  stop(): void { this.end('stopped'); }
  dispose(): void { this.end('stopped'); }

  private end(code: SandboxCode, detail = ''): void {
    this.worker?.terminate();
    this.worker = null;
    this.ready = null;
    const error = new SandboxError(code, detail);
    this.failLoad?.(error);
    this.failLoad = null;
    for (const c of this.calls.values()) { if (c.timer) clearTimeout(c.timer); c.reject(error); }
    this.calls.clear();
  }
}
