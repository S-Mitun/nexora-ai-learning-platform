/** Marking answers in the labs: our engine's number against the student's, with a stated tolerance. */
import type { Task, WorkStep } from './model';

export const QUESTION_SHARE = 0.02; // an answer within 2% is right: working with rounded numbers is fine
export const GUESS_SHARE = 0.1; // a prediction within 10% is a good prediction

/** A typed number, or null. "1,000" and "2x" are not numbers here: better to ask again than to misread. */
export function readNumber(text: string): number | null {
  const s = text.trim().replace(/[−–]/g, '-');
  if (!/^[+-]?([0-9]+([.][0-9]*)?|[.][0-9]+)(e[+-]?[0-9]+)?$/i.test(s)) return null;
  const x = Number(s);
  return Number.isFinite(x) ? x : null;
}

export function isRight(given: number, truth: number, exact: boolean | undefined, share: number): boolean {
  if (exact) return Math.abs(given - truth) < 1e-9;
  // a share of zero is nothing, so for zero itself a rounding error is allowed; small numbers keep their share
  return Math.abs(given - truth) <= (Math.abs(truth) < 1e-9 ? 0.005 : share * Math.abs(truth));
}

/** Which lines lose their number: with some help the last half (at least one, at least one line stays if there are two);
 *  on your own all of them. The first gaps come at the end, so the student finishes a solution that was begun. */
export function gaps(steps: WorkStep[], help: 'full' | 'partial' | 'own'): Set<number> {
  if (help === 'full') return new Set();
  if (help === 'own') return new Set(steps.keys());
  return new Set([...steps.keys()].slice(steps.length === 1 ? 0 : -Math.ceil(steps.length / 2)));
}

/** A line as shown while it has gaps before or on it: numbers that would give a gap away are left out. */
export function veiled(task: Task, hidden: Set<number>): WorkStep[] {
  const first = Math.min(...hidden, Infinity);
  return task.steps.map((s, i) => (i > first ? { ...s, filled: undefined } : s));
}

export const lessHelp = (help: 'full' | 'partial' | 'own') => (help === 'full' ? 'partial' : 'own');
