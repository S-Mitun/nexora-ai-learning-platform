/** The Mistake Library: which labs can name mistakes, and which of them belongs to a topic of the syllabus. */
import { labsForTopics } from '../registry';
import { SUBNET_RULES } from './subnet';

export * from './types';

/** Every rule, whichever lab it belongs to: enough to list them (id and lab). A lab runs its own typed list. */
export const MISTAKE_RULES: { id: string; lab: string }[] = [...SUBNET_RULES].map(({ id, lab }) => ({ id, lab }));

/** Labs that have mistake rules. */
export const MISTAKE_LABS: string[] = [...new Set(MISTAKE_RULES.map((r) => r.lab))];

/** The lab that can run and name mistakes for this topic title, or null. Nothing is guessed: no match, no lab. */
export function mistakeLabFor(topicTitle: string): string | null {
  return labsForTopics([topicTitle]).find((x) => MISTAKE_LABS.includes(x.lab.id))?.lab.id ?? null;
}
