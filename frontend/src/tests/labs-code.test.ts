// @vitest-environment node
/** 17R part 5: the SQL lab with real SQLite and the tracer with real Python (Pyodide), both from node_modules. */
import { createRequire } from 'module';
import { dirname, join } from 'path';
import initSqlJs from 'sql.js';
import { loadPyodide } from 'pyodide';
import { beforeAll, describe, expect, it } from 'vitest';
import { EMPTY_PAGE, prepare, type PythonHost, type Trace } from '../features/labs/code/python';
import { compare, fill, readTables, runSql, SQL_TASKS, type SqlDatabase } from '../features/labs/code/sql';

const at = createRequire(import.meta.url);

describe('SQL lab', () => {
  let fresh: () => SqlDatabase;
  beforeAll(async () => {
    const SQL = await initSqlJs({ locateFile: (f: string) => join(dirname(at.resolve('sql.js')), f) });
    fresh = () => { const db = new SQL.Database() as unknown as SqlDatabase; fill(db); return db; };
  });

  it('has real tables and answers real queries', () => {
    const db = fresh();
    expect(readTables(db).map((t) => [t.name, t.table.rows.length])).toEqual([['planets', 8], ['elements', 25], ['discoveries', 13]]);
    const r = runSql(db, "SELECT name FROM planets WHERE diameter_km > 50000 ORDER BY diameter_km DESC; SELECT COUNT(*) AS n FROM elements");
    expect(r.error).toBeNull();
    expect(r.tables[0]).toEqual({ columns: ['name'], rows: [['Jupiter'], ['Saturn'], ['Uranus']], total: 3 });
    expect(r.tables[1].rows).toEqual([[25]]);
  });

  it('lets the student change the tables', () => {
    const db = fresh();
    const r = runSql(db, "UPDATE planets SET has_rings = 0 WHERE name = 'Jupiter'; CREATE TABLE mine (a); INSERT INTO mine VALUES (1), (2);");
    expect(r).toMatchObject({ error: null, tables: [] });
    expect(r.changed).toBeGreaterThanOrEqual(3);
    expect(runSql(db, 'SELECT SUM(has_rings) FROM planets').tables[0].rows).toEqual([[3]]);
    expect(readTables(db).at(-1)).toEqual({ name: 'mine', table: { columns: ['a'], rows: [[1], [2]] } });
  });

  it('says what SQLite says about a mistake, and keeps the results before it', () => {
    const r = runSql(fresh(), 'SELECT 1; SELEC 2');
    expect(r.tables).toHaveLength(1);
    expect(r.error).toMatch(/syntax error/);
    expect(runSql(fresh(), 'SELECT colour FROM planets').error).toMatch(/no such column: colour/);
    const many = runSql(fresh(), 'WITH RECURSIVE n(i) AS (SELECT 1 UNION ALL SELECT i + 1 FROM n WHERE i < 5000) SELECT i FROM n').tables[0];
    expect([many.total, many.rows.length]).toEqual([5000, 200]);
  });

  it('marks tasks by the result, not by the wording', () => {
    for (const task of SQL_TASKS) {
      const want = runSql(fresh(), task.answer).tables[0];
      expect(want.rows.length).toBeGreaterThan(0);
      expect(compare(want, want, task.ordered)).toBe('right');
    }
    const want = (key: string) => { const t = SQL_TASKS.find((x) => x.key === key)!; return [runSql(fresh(), t.answer).tables[0], t.ordered] as const; };
    const got = (sql: string) => runSql(fresh(), sql).tables[0];
    const check = (key: string, sql: string) => compare(got(sql), ...want(key));
    expect(check('with_rings', "SELECT name FROM planets WHERE name IN ('Saturn', 'Jupiter', 'Neptune', 'Uranus') ORDER BY name")).toBe('right');
    expect(check('with_rings', 'SELECT name FROM planets')).toBe('too_many');
    expect(check('with_rings', 'SELECT name, has_rings FROM planets')).toBe('columns');
    expect(check('with_rings', 'SELECT name FROM planets WHERE has_rings = 0')).toBe('values');
    expect(check('largest', 'SELECT name FROM planets ORDER BY diameter_km LIMIT 3')).toBe('values');
    expect(check('largest', "SELECT name FROM planets WHERE diameter_km > 51000 ORDER BY diameter_km")).toBe('order');
    expect(check('many', 'SELECT person, COUNT(*) AS found FROM discoveries GROUP BY 1 HAVING found >= 2')).toBe('right');
    expect(want('many')[0].rows).toEqual([['Humphry Davy', 2]]);
    expect(check('above_average', 'SELECT 1 WHERE 0')).toBe('too_few');
    expect(compare(undefined, want('largest')[0])).toBe('no_table');
  });
});

describe('Python tracer', () => {
  let trace: (code: string, input?: string) => Trace;
  beforeAll(async () => {
    const py = await loadPyodide({ indexURL: dirname(at.resolve('pyodide')), jsglobals: EMPTY_PAGE, stdout: () => undefined, stderr: () => undefined });
    const run = prepare(py as unknown as PythonHost);
    trace = (code, input = '') => run(code, input);
  }, 120_000);

  it('stops at every line with the values at that moment', () => {
    const r = trace('total = 0\nfor n in [2, 3]:\n    total = total + n\nprint(total)\n');
    expect(r.error).toBeNull();
    expect(r.output).toBe('5\n');
    expect(r.steps.map((s) => s.line)).toEqual([1, 2, 3, 2, 3, 2, 4, 4]);
    expect(r.steps[4].names).toEqual([['total', '2'], ['n', '3']]);
    expect(r.steps.at(-1)).toMatchObject({ event: 'end', printed: 2 });
  });

  it('follows calls and what they give back', () => {
    const r = trace('def fact(n):\n    if n <= 1:\n        return 1\n    return n * fact(n - 1)\nx = fact(3)\n');
    const back = r.steps.filter((s) => s.event === 'return').map((s) => [s.stack.join('>'), s.value]);
    expect(back).toEqual([['main>fact>fact>fact', '1'], ['main>fact>fact', '2'], ['main>fact', '6']]);
    expect(r.steps.at(-1)!.names).toEqual([['fact', 'function fact'], ['x', '6']]);
  });

  it('explains mistakes with their line', () => {
    expect(trace('a = 1\nb = a / 0\n').error).toEqual({ type: 'ZeroDivisionError', message: 'division by zero', line: 2 });
    expect(trace('print("a"\n').error).toMatchObject({ type: 'SyntaxError', line: 1 });
    expect(trace('print(zz)').error).toMatchObject({ type: 'NameError', line: 1 });
  });

  it('reads typed input, and says when a line is missing', () => {
    expect(trace('n = int(input("n? "))\nprint(n * 2)', '21')).toMatchObject({ output: 'n? 21\n42\n', error: null });
    expect(trace('input()').error).toMatchObject({ type: 'EOFError' });
  });

  it('stops endless programs, even ones that catch every exception', () => {
    const r = trace('i = 0\nwhile True:\n    try:\n        i += 1\n    except Exception:\n        pass\n');
    expect(r.stopped).toBe('steps');
    expect(r.steps).toHaveLength(1000);
    expect(trace('print("x" * 50000)').stopped).toBe('output');
  });

  it('keeps the program away from the page and the network', () => {
    expect(trace('import js\njs.fetch("https://example.com")').error).toMatchObject({ type: 'AttributeError' });
    expect(trace('from js import document\nprint(document)').output).not.toMatch(/object/);
    expect(trace('from js import localStorage').error?.type).toBe('ImportError');
  });

  it('starts clean each time', () => {
    trace('secret = 1');
    expect(trace('print(secret)').error).toMatchObject({ type: 'NameError' });
  });
});
