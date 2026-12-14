/** SQLite in a Web Worker (sql.js, from our own build, no CDN). It runs the student's SQL, and our own answer to a task on
 *  fresh tables. */
import initSqlJs from 'sql.js';
import wasmUrl from 'sql.js/dist/sql-wasm-browser.wasm?url';
import { compare, fill, readTables, runSql, type SqlDatabase } from './sql';

type Job = { id: number } & (
  | { kind: 'open'; saved: Uint8Array | null } | { kind: 'run'; sql: string } | { kind: 'tables' }
  | { kind: 'task'; sql: string; answer: string; ordered: boolean });

const post = (m: unknown) => (self as unknown as { postMessage: (x: unknown) => void }).postMessage(m);
let db: SqlDatabase | null = null;

initSqlJs({ locateFile: () => wasmUrl }).then((SQL) => {
  const make = (saved?: Uint8Array | null) => {
    const made = new SQL.Database(saved ?? undefined) as unknown as SqlDatabase;
    if (!saved) fill(made);
    return made;
  };
  const work = (job: Job): unknown => {
    if (job.kind === 'open') { db?.close(); db = make(job.saved); return readTables(db); }
    if (job.kind === 'task') {
      const [mine, right] = [make(), make()];
      try {
        const result = runSql(mine, job.sql);
        const want = runSql(right, job.answer).tables[0];
        return { result, want, verdict: result.error ? 'error' : compare(result.tables[result.tables.length - 1], want, job.ordered) };
      } finally { mine.close(); right.close(); }
    }
    db ??= make();
    if (job.kind === 'tables') return readTables(db);
    const result = runSql(db, job.sql);
    const tables = readTables(db);
    return { result, tables, saved: db.export() };
  };
  self.onmessage = (e: MessageEvent<Job>) => {
    try { post({ type: 'done', id: e.data.id, value: work(e.data) }); } catch (err) { post({ type: 'error', id: e.data.id, message: err instanceof Error ? err.message : String(err) }); }
  };
  post({ type: 'ready' });
}).catch((err: unknown) => post({ type: 'failed', message: err instanceof Error ? err.message : String(err) }));
