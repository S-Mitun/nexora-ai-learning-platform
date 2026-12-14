/** Python in a Web Worker (Pyodide, from our own server, no CDN). It runs only text the student typed, with no way to
 *  reach the network, the page or storage. */
import { EMPTY_PAGE, prepare, type PythonHost, type Trace } from './python';

const post = (m: unknown) => (self as unknown as { postMessage: (x: unknown) => void }).postMessage(m);
// the files are put at /pyodide/ by vite.config.ts; the address is built here so that the bundler leaves it alone
const home = new URL(`${import.meta.env.BASE_URL}pyodide/`, self.location.origin).href;

async function start(): Promise<(code: string, input: string) => Trace> {
  const { loadPyodide } = await import(/* @vite-ignore */ `${home}pyodide.mjs`) as { loadPyodide: (o: Record<string, unknown>) => Promise<PythonHost> };
  const py = await loadPyodide({ indexURL: home, jsglobals: EMPTY_PAGE, stdout: () => undefined, stderr: () => undefined });
  const trace = prepare(py);
  for (const name of ['fetch', 'XMLHttpRequest', 'WebSocket', 'EventSource', 'WebTransport', 'importScripts', 'indexedDB', 'caches', 'BroadcastChannel', 'Worker']) {
    try { Object.defineProperty(self, name, { value: undefined, configurable: false, writable: false }); } catch { /* not in this browser */ }
  }
  return trace;
}

start().then((trace) => {
  self.onmessage = (e: MessageEvent<{ id: number; code: string; input: string }>) => {
    try { post({ type: 'done', id: e.data.id, value: trace(e.data.code, e.data.input) }); } catch (err) { post({ type: 'error', id: e.data.id, message: err instanceof Error ? err.message : String(err) }); }
  };
  post({ type: 'ready' });
}).catch((err: unknown) => post({ type: 'failed', message: err instanceof Error ? err.message : String(err) }));
