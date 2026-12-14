/** Where the one next step of a topic leads. */
import { labsForTopics } from '../labs/registry';
import type { GapTopic } from './types';

/** Labs that can run the student's own mistake. */
const MISTAKE_LABS = new Set(['subnet']);
export const mistakeLab = (title: string): string | null =>
  labsForTopics([title]).find(({ lab }) => MISTAKE_LABS.has(lab.id))?.lab.id ?? null;

/** The address of the next step. Steps about solving go to the lab when the topic has one, else to Practice. */
export function nextLink(topic: GapTopic, subjectId: string): string {
  const lab = mistakeLab(topic.title);
  const place = `subject=${subjectId}&topic=${topic.id}`;
  switch (topic.next) {
    case 'run_mistake': return lab ? `/labs/${lab}?${place}` : `/progress?tab=mistakes&subject=${subjectId}`;
    case 'alone': case 'check_again': return lab ? `/labs/${lab}?${place}&step=prove` : `/practice?${place}`;
    case 'try_first': return lab ? `/labs/${lab}?${place}` : `/practice?${place}`;
    case 'cards': return '/revision';
    case 'add_notes': return `/subjects/${subjectId}?tab=files`;
    case 'one_more': case 'practise': return `/practice?${place}`;
    default: return `/subjects/${subjectId}/topics/${topic.id}`;
  }
}

/** The words on the button: a wrong topic without a lab cannot "run" the mistake, it shows the mistakes instead. */
export const nextLabel = (topic: GapTopic): string =>
  (topic.next === 'run_mistake' && !mistakeLab(topic.title) ? 'see_mistakes' : topic.next === 'none' ? 'open' : topic.next);
