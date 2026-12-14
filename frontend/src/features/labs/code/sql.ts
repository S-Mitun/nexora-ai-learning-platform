/** The SQL lab (17R, feature 3): a real SQLite database in the browser. The tables hold real facts; the student can change
 *  them, and every result is computed by SQLite. */
import { MASS } from '../engine/chemistry';

export type Cell = string | number | null;
export interface Table { columns: string[]; rows: Cell[][] }
export interface SqlResult { tables: (Table & { total: number })[]; changed: number; error: string | null; ms?: number }

export interface SqlDatabase {
  run: (sql: string, params?: Cell[]) => unknown;
  exec: (sql: string) => { columns: string[]; values: unknown[][] }[];
  iterateStatements: (sql: string) => Iterable<{ step: () => boolean; get: () => unknown[]; getColumnNames: () => string[]; free: () => boolean }>;
  getRowsModified: () => number;
  export: () => Uint8Array;
  close: () => void;
}

export const MAX_ROWS = 200; // shown; all are counted
const MAX_COUNT = 100_000;

/** Eight planets: NASA planetary fact sheet (mean distance from the Sun in million km, year in Earth days). */
const PLANETS: Cell[][] = [
  ['Mercury', 4879, 57.9, 88, 167, 0], ['Venus', 12104, 108.2, 224.7, 464, 0], ['Earth', 12756, 149.6, 365.2, 15, 0], ['Mars', 6792, 228, 687, -65, 0],
  ['Jupiter', 142984, 778.5, 4331, -110, 1], ['Saturn', 120536, 1432, 10747, -140, 1], ['Uranus', 51118, 2867, 30589, -195, 1], ['Neptune', 49528, 4515, 59800, -200, 1],
];
/** Elements with their state at room temperature. Atomic weights are the ones the chemistry labs use. */
const ELEMENTS: Cell[][] = ([
  [1, 'H', 'Hydrogen', 'gas'], [2, 'He', 'Helium', 'gas'], [3, 'Li', 'Lithium', 'solid'], [6, 'C', 'Carbon', 'solid'], [7, 'N', 'Nitrogen', 'gas'], [8, 'O', 'Oxygen', 'gas'],
  [9, 'F', 'Fluorine', 'gas'], [10, 'Ne', 'Neon', 'gas'], [11, 'Na', 'Sodium', 'solid'], [12, 'Mg', 'Magnesium', 'solid'], [13, 'Al', 'Aluminium', 'solid'], [15, 'P', 'Phosphorus', 'solid'],
  [16, 'S', 'Sulfur', 'solid'], [17, 'Cl', 'Chlorine', 'gas'], [18, 'Ar', 'Argon', 'gas'], [19, 'K', 'Potassium', 'solid'], [20, 'Ca', 'Calcium', 'solid'], [26, 'Fe', 'Iron', 'solid'],
  [29, 'Cu', 'Copper', 'solid'], [35, 'Br', 'Bromine', 'liquid'], [47, 'Ag', 'Silver', 'solid'], [53, 'I', 'Iodine', 'solid'], [79, 'Au', 'Gold', 'solid'], [80, 'Hg', 'Mercury', 'liquid'], [92, 'U', 'Uranium', 'solid'],
] as [number, string, string, string][]).map(([n, s, name, state]) => [n, s, name, MASS[s], state]);
/** Who is credited with finding an element, and when. Elements known since ancient times have no row. */
const DISCOVERIES: Cell[][] = [
  ['P', 'Hennig Brand', 1669], ['H', 'Henry Cavendish', 1766], ['N', 'Daniel Rutherford', 1772], ['Cl', 'Carl Wilhelm Scheele', 1774], ['U', 'Martin Klaproth', 1789],
  ['Na', 'Humphry Davy', 1807], ['K', 'Humphry Davy', 1807], ['I', 'Bernard Courtois', 1811], ['Li', 'Johan August Arfwedson', 1817], ['Br', 'Antoine Balard', 1826],
  ['F', 'Henri Moissan', 1886], ['Ar', 'Lord Rayleigh and William Ramsay', 1894], ['Ne', 'William Ramsay and Morris Travers', 1898],
];

export const SCHEMA = `
CREATE TABLE planets (name TEXT PRIMARY KEY, diameter_km INTEGER, distance_mkm REAL, year_days REAL, mean_temp_c INTEGER, has_rings INTEGER);
CREATE TABLE elements (number INTEGER PRIMARY KEY, symbol TEXT UNIQUE, name TEXT, mass REAL, state TEXT);
CREATE TABLE discoveries (symbol TEXT REFERENCES elements(symbol), person TEXT, year INTEGER);
`;

export function fill(db: SqlDatabase): void {
  db.run(SCHEMA);
  PLANETS.forEach((r) => db.run('INSERT INTO planets VALUES (?,?,?,?,?,?)', r));
  ELEMENTS.forEach((r) => db.run('INSERT INTO elements VALUES (?,?,?,?,?)', r));
  DISCOVERIES.forEach((r) => db.run('INSERT INTO discoveries VALUES (?,?,?)', r));
}

const cell = (v: unknown): Cell => (v === null || typeof v === 'number' || typeof v === 'string' ? v : v instanceof Uint8Array ? `${v.length} bytes` : String(v));

/** Runs the student's statements one by one. An error keeps the results before it and says what SQLite said. */
export function runSql(db: SqlDatabase, sql: string): SqlResult {
  const tables: SqlResult['tables'] = [];
  let changed = 0;
  try {
    for (const statement of db.iterateStatements(sql)) {
      const columns = statement.getColumnNames();
      const rows: Cell[][] = [];
      let total = 0;
      while (statement.step()) {
        total += 1;
        if (rows.length < MAX_ROWS) rows.push(statement.get().map(cell));
        if (total >= MAX_COUNT) break;
      }
      if (columns.length) tables.push({ columns, rows, total }); else changed += db.getRowsModified();
    }
    return { tables, changed, error: null };
  } catch (err) {
    return { tables, changed, error: err instanceof Error ? err.message : String(err) };
  }
}

/** The tables as they are now (the student may have changed them or made new ones). */
export function readTables(db: SqlDatabase): { name: string; table: Table }[] {
  const names = db.exec("SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%' ORDER BY rowid")[0]?.values ?? [];
  return names.slice(0, 20).map(([name]) => {
    const found = db.exec(`SELECT * FROM "${String(name).replace(/"/g, '""')}" LIMIT 100`)[0];
    const columns = found?.columns ?? (db.exec(`PRAGMA table_info("${String(name).replace(/"/g, '""')}")`)[0]?.values ?? []).map((r) => String(r[1]));
    return { name: String(name), table: { columns, rows: (found?.values ?? []).map((r) => r.map(cell)) } };
  });
}

// ---------------------------------------------------------------- tasks
export interface SqlTask { key: string; level: 'easy' | 'moderate' | 'difficult' | 'advanced'; answer: string; ordered?: boolean }
/** The answers are run by SQLite on fresh tables, so the right result is always computed. */
export const SQL_TASKS: SqlTask[] = [
  { key: 'all_planets', level: 'easy', answer: 'SELECT name, diameter_km FROM planets' },
  { key: 'with_rings', level: 'easy', answer: 'SELECT name FROM planets WHERE has_rings = 1' },
  { key: 'largest', level: 'moderate', answer: 'SELECT name FROM planets ORDER BY diameter_km DESC LIMIT 3', ordered: true },
  { key: 'by_state', level: 'moderate', answer: 'SELECT state, COUNT(*) FROM elements GROUP BY state' },
  { key: 'who', level: 'difficult', answer: 'SELECT e.name, d.person FROM elements e JOIN discoveries d ON d.symbol = e.symbol' },
  { key: 'many', level: 'difficult', answer: 'SELECT person, COUNT(*) FROM discoveries GROUP BY person HAVING COUNT(*) > 1' },
  { key: 'ancient', level: 'advanced', answer: 'SELECT e.name FROM elements e LEFT JOIN discoveries d ON d.symbol = e.symbol WHERE d.symbol IS NULL' },
  { key: 'above_average', level: 'advanced', answer: 'SELECT name FROM planets WHERE diameter_km > (SELECT AVG(diameter_km) FROM planets)' },
];

const same = (a: Cell, b: Cell) => (typeof a === 'number' && typeof b === 'number' ? Math.abs(a - b) <= 1e-6 * Math.max(1, Math.abs(a), Math.abs(b)) : a === b);

export type Verdict = 'right' | 'no_table' | 'columns' | 'too_many' | 'too_few' | 'order' | 'values';
/** Compares the student's table with the right one: column names do not matter, the columns' order does. */
export function compare(got: (Table & { total?: number }) | undefined, want: Table, ordered = false): Verdict {
  if (!got) return 'no_table';
  if (got.columns.length !== want.columns.length) return 'columns';
  const count = got.total ?? got.rows.length;
  if (count !== want.rows.length) return count > want.rows.length ? 'too_many' : 'too_few';
  const equal = (a: Cell[], b: Cell[]) => a.every((x, i) => same(x, b[i]));
  if (want.rows.every((r, i) => equal(r, got.rows[i]))) return 'right';
  const left = [...got.rows];
  for (const r of want.rows) {
    const i = left.findIndex((g) => equal(g, r));
    if (i < 0) return 'values';
    left.splice(i, 1);
  }
  return ordered ? 'order' : 'right';
}
