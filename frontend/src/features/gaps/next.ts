/** Where the one next step of a topic leads. */
import { mistakeLabFor } from '../labs/mistakes';
import type { GapTopic } from './types';

/** The lab that can run the student's own mistake on this topic, or null. */
export const mistakeLab = mistakeLabFor;

/** The address of the next step. Steps about solving go to the lab when the topic has one, else to Practice. */
export function nextLink(topic: GapTopic, subjectId: string): string {
  const lab = mistakeLab(topic.title);
  const place = `subject=${subjectId}&topic=${topic.id}`;
  switch (topic.next) {
    case 'run_mistake': return lab ? `/labs/${lab}?${place}` : `/progress?tab=mistakes&subject=${subjectId}`;
    case 'alone': case 'check_again': return lab ? `/labs/${lab}?${place}&step=prove` : `/practice?${place}`;
    case 'try_first': return lab ? `/labs/${lab}?${place}` : `/practice?${place}`;
    case 'cards': return '/revision';
    case 'add_notes': return lab ? `/labs/${lab}?${place}` : `/subjects/${subjectId}?tab=files`; // a lab needs no file
    case 'one_more': case 'practise': return `/practice?${place}`;
    default: return `/subjects/${subjectId}/topics/${topic.id}`;
  }
}

/** The words on the button. A wrong topic without a lab cannot "run" the mistake: it shows the mistakes instead.
 *  A topic without a file can still be tried when it has a lab. */
export function nextLabel(topic: GapTopic): string {
  const lab = mistakeLab(topic.title);
  if (topic.next === 'run_mistake' && !lab) return 'see_mistakes';
  if (topic.next === 'add_notes' && lab) return 'try_first';
  return topic.next === 'none' ? 'open' : topic.next;
}
