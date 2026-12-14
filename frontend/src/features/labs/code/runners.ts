/** What the code labs call. The workers and their large files are loaded when the student first runs something. */
import type { Trace } from './python';
import { Sandbox, type WorkerLike } from './sandbox';
import type { SqlResult, Table, Verdict } from './sql';

export type Tables = { name: string; table: Table }[];
export interface TaskResult { result: SqlResult; want: Table; verdict: Verdict | 'error' }
export interface SqlRunner {
  tables: () => Promise<Tables>;
  run: (sql: string) => Promise<{ result: SqlResult; tables: Tables }>;
  task: (sql: string, answer: string, ordered: boolean) => Promise<TaskResult>;
  reset: () => Promise<Tables>;
  stop: () => void;
}
export interface PythonRunner { run: (code: string, input: string) => Promise<Trace>; stop: () => void }

export const SQL_LIMIT = 5_000;
export const PYTHON_LIMIT = 10_000;

export function sqlRunner(make: () => WorkerLike = () => new Worker(new URL('./sql.worker.ts', import.meta.url), { type: 'module' }) as unknown as WorkerLike): SqlRunner {
  const box = new Sandbox(make);
  let saved: Uint8Array | null = null; // the tables after the last finished run: a stopped query does not lose them
  let opened = 0;
  const open = async (): Promise<Tables | null> => {
    await box.load();
    if (opened === box.starts) return null;
    opened = box.starts;
    return box.call<Tables>({ kind: 'open', saved }, SQL_LIMIT);
  };
  return {
    tables: async () => (await open()) ?? box.call<Tables>({ kind: 'tables' }, SQL_LIMIT),
    run: async (sql) => {
      await open();
      const r = await box.call<{ result: SqlResult; tables: Tables; saved: Uint8Array }>({ kind: 'run', sql }, SQL_LIMIT);
      saved = r.saved;
      return r;
    },
    task: async (sql, answer, ordered) => { await open(); return box.call<TaskResult>({ kind: 'task', sql, answer, ordered }, SQL_LIMIT); },
    reset: async () => { saved = null; await box.load(); opened = box.starts; return box.call<Tables>({ kind: 'open', saved: null }, SQL_LIMIT); },
    stop: () => box.stop(),
  };
}

export function pythonRunner(make: () => WorkerLike = () => new Worker(new URL('./python.worker.ts', import.meta.url), { type: 'module' }) as unknown as WorkerLike): PythonRunner {
  const box = new Sandbox(make);
  return { run: (code, input) => box.call<Trace>({ code, input }, PYTHON_LIMIT), stop: () => box.stop() };
}
