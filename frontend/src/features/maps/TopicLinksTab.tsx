/** Pathways › What comes first: links between topics ("learn B before A"), each with its reason and how sure Nexora is.
 *  The student confirms, removes or turns them round. Every answer is also kept as a label for a later trained model;
 *  how many exist is shown, and nothing pretends that such a model is already there. */
import { useState } from 'react';
import { Link } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { ArrowLeftRight, Check, FileSearch, Plus, X } from 'lucide-react';
import { Alert, Badge, Button, buttonClass, Card, CardBody, CardHeader, EmptyState, ErrorState, Field, ProgressBar, Select, Skeleton } from '../../components/ui/primitives';
import { useToast } from '../../components/ui/toast';
import { useHubSubject } from '../subjects/hubSubject';
import { useSubjects } from '../subjects/hooks';
import { ProofList } from './ConceptPanel';
import { useLinkActions, useTopicLinks } from './hooks';
import type { TopicLink, TopicLinks } from './types';

const SHOW = ['open', 'confirmed', 'removed'] as const;

export function SubjectPicker({ value, onChange }: { value: string; onChange: (id: string) => void }) {
  const { t } = useTranslation();
  const subjects = useSubjects();
  return (
    <label className="flex items-center gap-2 text-sm">{t('maps.subject')}
      <Select className="w-64 max-w-full" value={value} onChange={(e) => onChange(e.target.value)}>
        {!value && <option value="">{t('maps.choose_subject')}</option>}
        {subjects.data?.subjects.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
      </Select>
    </label>
  );
}

function LinkRow({ link, subjectId }: { link: TopicLink; subjectId: string }) {
  const { t } = useTranslation();
  const { notify } = useToast();
  const { label } = useLinkActions(subjectId);
  const decide = (decision: 'confirm' | 'remove' | 'reverse') => label.mutate({ topic_id: link.topic_id, needs_topic_id: link.needs_topic_id, decision }, {
    onError: (e) => notify({ kind: 'error', title: (e as Error).message }),
  });
  const busy = label.isPending;
  return (
    <li className="space-y-2 py-3">
      <p className="text-sm text-nexora-text-main">
        {t('maps.link_first')} <strong>{link.needs}</strong>{' '}<span aria-hidden>→</span>{' '}{t('maps.link_then')} <strong>{link.topic}</strong>
      </p>
      <p className="flex flex-wrap items-center gap-2 text-xs text-nexora-text-secondary">
        <Badge tone={link.confidence === 'high' ? 'success' : link.confidence === 'medium' ? 'primary' : 'neutral'}>{t(`maps.sure_${link.confidence}`)}</Badge>
        {t(`maps.basis_${link.basis}`, { words: link.shared ?? '' })}
      </p>
      <ProofList proofs={link.evidence} />
      <div className="flex flex-wrap gap-2" role="group" aria-label={t('maps.is_right', { first: link.needs, then: link.topic })}>
        {link.status !== 'confirmed' && <Button size="sm" variant="secondary" disabled={busy} icon={<Check className="h-3.5 w-3.5" aria-hidden />} onClick={() => decide('confirm')}>{t('maps.confirm')}</Button>}
        {link.status !== 'removed' && <Button size="sm" variant="secondary" disabled={busy} icon={<X className="h-3.5 w-3.5" aria-hidden />} onClick={() => decide('remove')}>{t('maps.not_needed')}</Button>}
        {link.status !== 'removed' && <Button size="sm" variant="ghost" disabled={busy} icon={<ArrowLeftRight className="h-3.5 w-3.5" aria-hidden />} onClick={() => decide('reverse')}>{t('maps.reverse')}</Button>}
      </div>
    </li>
  );
}

/** The student adds a link of their own: "first this, then that". */
function AddLink({ topics, subjectId }: { topics: TopicLinks['topics']; subjectId: string }) {
  const { t } = useTranslation();
  const { notify } = useToast();
  const { label } = useLinkActions(subjectId);
  const [first, setFirst] = useState('');
  const [then, setThen] = useState('');
  const options = topics.map((x) => <option key={x.id} value={x.id}>{x.unit ? `${x.unit}. ` : ''}{x.title}</option>);
  return (
    <form className="grid items-end gap-2 sm:grid-cols-[1fr_1fr_auto]" onSubmit={(e) => {
      e.preventDefault();
      label.mutate({ topic_id: then, needs_topic_id: first, decision: 'confirm' }, {
        onSuccess: () => { setFirst(''); setThen(''); notify({ kind: 'success', title: t('maps.link_added') }); },
        onError: (err) => notify({ kind: 'error', title: (err as Error).message }),
      });
    }}>
      <Field label={t('maps.link_first')}>{(p) => <Select {...p} value={first} onChange={(e) => setFirst(e.target.value)}><option value="">{t('maps.choose_topic')}</option>{options}</Select>}</Field>
      <Field label={t('maps.link_then')}>{(p) => <Select {...p} value={then} onChange={(e) => setThen(e.target.value)}><option value="">{t('maps.choose_topic')}</option>{options}</Select>}</Field>
      <Button type="submit" variant="secondary" loading={label.isPending} disabled={!first || !then || first === then} icon={<Plus className="h-4 w-4" aria-hidden />}>{t('maps.link_add')}</Button>
    </form>
  );
}

/** `find`: offer "Look in my files", which reads the student's own pages (Pathways Section 2 only). */
export function TopicLinksTab({ subjectId: fixed, find: canFind = false }: { subjectId?: string; find?: boolean }) {
  const { t } = useTranslation();
  const { notify } = useToast();
  const [focus, setFocus] = useHubSubject('pathways');
  const subjectId = fixed ?? focus;
  const links = useTopicLinks(subjectId);
  const { find } = useLinkActions(subjectId);
  const [show, setShow] = useState<(typeof SHOW)[number]>('open');
  const data = links.data;
  const rank = { high: 0, medium: 1, low: 2 };
  const rows = (data?.links ?? []).filter((l) => (show === 'open' ? l.status === 'suggested' : l.status === show))
    .sort((a, b) => rank[a.confidence] - rank[b.confidence]);
  const count = (s: (typeof SHOW)[number]) => (data?.links ?? []).filter((l) => (s === 'open' ? l.status === 'suggested' : l.status === s)).length;
  return (
    <div className="space-y-4">
      {!fixed && <SubjectPicker value={subjectId} onChange={setFocus} />}
      {links.isLoading && <Skeleton className="h-48" />}
      {links.error && <ErrorState error={links.error} onRetry={() => void links.refetch()} />}
      {data?.subject && !data.subject.has_syllabus && (
        <Card><EmptyState title={t('maps.links_no_syllabus')} action={<Link to="/subjects?tab=syllabus#import" className={buttonClass()}>{t('subjects.import_syllabus')}</Link>} /></Card>
      )}
      {data?.subject?.has_syllabus && (
        <>
          <Card>
            <CardHeader title={t('maps.links_title')} description={t('maps.links_text')}
              action={canFind ? <Button size="sm" variant="secondary" loading={find.isPending} icon={<FileSearch className="h-3.5 w-3.5" aria-hidden />}
                onClick={() => find.mutate(undefined, {
                  onSuccess: (d) => notify({ kind: d.found ? 'success' : 'info', title: d.found ? t('maps.links_found', { count: d.found }) : t('maps.links_found_none') }),
                  onError: (e) => notify({ kind: 'error', title: (e as Error).message }),
                })}>{t('maps.links_find')}</Button> : undefined} />
            <CardBody className="space-y-3 pt-3">
              <div className="flex flex-wrap gap-1" role="group" aria-label={t('maps.view')}>
                {SHOW.map((s) => <Button key={s} size="sm" variant={show === s ? 'primary' : 'ghost'} aria-pressed={show === s} onClick={() => setShow(s)}>{t(`maps.show_${s}`)} ({count(s)})</Button>)}
              </div>
              {rows.length === 0 ? <p className="text-sm text-nexora-text-secondary">{t('maps.links_none')}</p>
                : <ul className="max-h-[70vh] divide-y divide-nexora-border overflow-y-auto">{rows.map((l) => <LinkRow key={`${l.needs_topic_id}-${l.topic_id}`} link={l} subjectId={subjectId} />)}</ul>}
              {data.topics.length > 1 && <details className="text-sm"><summary className="cursor-pointer text-nexora-primary">{t('maps.link_own')}</summary><div className="mt-2"><AddLink topics={data.topics} subjectId={subjectId} /></div></details>}
            </CardBody>
          </Card>
          <Alert title={t('maps.labels_n', { count: data.labels.total, needed: data.labels.needed })}>
            <div className="my-2 max-w-sm"><ProgressBar value={Math.min(data.labels.total, data.labels.needed)} max={data.labels.needed} label={t('maps.labels_bar')} /></div>
            <p>{t('maps.labels_text', { needed: data.labels.needed })}</p>
          </Alert>
        </>
      )}
    </div>
  );
}
