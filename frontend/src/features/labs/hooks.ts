import { useEffect, useMemo } from 'react';
import { api } from '../../lib/api';
import { useSubject } from '../subjects/hooks';
import type { Level } from './engine/spec';
import { labsForTopics } from './registry';

export interface TopicRef { id: string; title: string; unit: string }

/** The topics of one subject from its syllabus, and the ready labs that belong to them. */
export function useSubjectLabs(subjectId: string) {
  const detail = useSubject(subjectId);
  const syllabus = detail.data?.syllabus ?? null;
  return useMemo(() => {
    const topics: TopicRef[] = (syllabus?.units ?? []).flatMap((u) => u.topics.map((tp) => ({ id: tp.id, title: tp.title, unit: u.title })));
    // a subtopic counts for its topic: "Sorting: bubble, merge" may only name them below the title
    const texts = (syllabus?.units ?? []).flatMap((u) => u.topics.map((tp) => ({ title: tp.title, all: [tp.title, ...tp.subtopics.map((s) => s.title)] })));
    const found = labsForTopics(texts.flatMap((x) => x.all));
    const matches = found.map(({ lab, titles }) => ({ lab, topics: texts.filter((x) => x.all.some((s) => titles.includes(s))).map((x) => x.title) }));
    return { loading: detail.isLoading, error: detail.error, hasSyllabus: Boolean(syllabus), topics, matches };
  }, [detail.isLoading, detail.error, syllabus]);
}

/** Notes once that a lab was opened. A failure is ignored: the lab itself needs no server. */
export function useLabOpened(labKey: string, level: Level, subjectId?: string) {
  useEffect(() => {
    void api.post('/labs/events', { lab_key: labKey, event: 'opened', level, subject_id: subjectId ?? null }).catch(() => undefined);
    // one note per opening, not one per level change
  }, [labKey]); // eslint-disable-line react-hooks/exhaustive-deps
}
