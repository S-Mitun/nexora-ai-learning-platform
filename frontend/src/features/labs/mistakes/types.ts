/**
 * The Mistake Library (Run My Mistake): a small frame every lab can use. A rule knows one mistake. It looks at the
 * question and the student's own answer, never at anything else, and it can run that answer to show where it fails.
 * When no rule fits, the lab says that it cannot name the mistake: nothing is guessed and no AI is asked.
 */

/** One line of a run. `say` is an i18n key under labs.run; `ok` is false where the student's answer fails. */
export interface Line { ok: boolean | null; say: string; vars: Record<string, string | number> }

/** Words for a mistake: i18n keys under labs.mistake, filled with `vars`. */
export interface Named { name: string; why: string; tip: string; vars: Record<string, string | number> }

export interface MistakeRule<Task, Answer, Id extends string = string> {
  id: Id;
  lab: string;
  /** Pure: does this answer hold this mistake? It must be false for every right answer. */
  detect: (task: Task, answer: Answer) => boolean;
  /** The student's own answer, run. At least one line has ok = false. */
  run: (task: Task, answer: Answer) => Line[];
  text: (task: Task, answer: Answer) => Named;
}

/** Every rule that fits, in the order of the library. Empty: the mistake has no name here. */
export const matching = <T, A, I extends string>(rules: MistakeRule<T, A, I>[], task: T, answer: A) => rules.filter((r) => r.detect(task, answer));
