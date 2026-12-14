/** The Python tracer (17R, feature 3): our tracer.py around the student's program, in Pyodide. */
import source from './tracer.py?raw';

export interface TraceStep { line: number; event: 'line' | 'return' | 'end'; names: [string, string][]; stack: string[]; printed: number; value?: string }
export interface Trace { steps: TraceStep[]; output: string; error: { type: string; message: string; line: number | null } | null; stopped: 'steps' | 'output' | null }

/** The few parts of Pyodide used here. */
export interface PythonHost { runPython: (code: string) => unknown; globals: { get: (name: string) => unknown } }

/** What a student program may reach in the page: nothing. `import js` gives an empty box, so there is no network, no
 *  storage and no page to touch. The timers are the ones Pyodide itself needs. */
export const EMPTY_PAGE = { setTimeout: globalThis.setTimeout?.bind(globalThis), clearTimeout: globalThis.clearTimeout?.bind(globalThis), Object, Array, Promise, Error, Uint8Array, ImageData: undefined, document: undefined };

export function prepare(py: PythonHost): (code: string, input: string) => Trace {
  py.runPython(source);
  const trace = py.globals.get('trace') as (code: string, input: string) => string;
  return (code, input) => JSON.parse(trace(code, input)) as Trace;
}
