/**
 * Topic knowledge view — one page per syllabus topic with everything Nexora knows about it, every link explained,
 * downloadable as PDF (print → Save as PDF) or Markdown. Opened by clicking a topic anywhere in the syllabus.
 */
import { Link, useParams } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import {
  ArrowLeft, ArrowRight, BookOpen, Download, FileText, FlaskConical, Globe, Lightbulb, ListTree, Printer, Target, Wrench,
} from 'lucide-react';
import type { ReactNode } from 'react';
import type { TopicKnowledge, TopicStatus } from '../../types';
import { Alert, Badge, Button, Card, CardBody, CardHeader, ErrorState, Select, Skeleton } from '../../components/ui/primitives';
import { useToast } from '../../components/ui/toast';
import { KindIcon } from '../materials/parts';
import { useTopicKnowledge, useTopicProgress } from './hooks';
import { levelWord } from './syllabus';

type T = (key: string, opts?: Record<string, unknown>) => string;

function where(m: TopicKnowledge['materials'][number], t: T): string {
  if (m.location_kind === 'document' || m.location_from === null) return t('materials.whole_document');
  const unit = m.location_kind === 'slide' ? t('materials.slide_short') : t('materials.page_short');
  return m.location_to && m.location_to !== m.location_from ? `${unit} ${m.location_from}–${m.location_to}` : `${unit} ${m.location_from}`;
}

/** Plain Markdown copy of the page (for sharing, printing elsewhere or keeping in notes). */
export function topicMarkdown(k: TopicKnowledge, t: T): string {
  const lines = [
    `# ${k.topic.title}`,
    '',
    `${k.subject.name}${k.subject.code ? ` (${k.subject.code})` : ''} · ${t('syllabus.unit')} ${k.unit.number}: ${k.unit.title}`,
    '',
  ];
  const section = (title: string, rows: string[]) => { if (rows.length) lines.push(`## ${title}`, '', ...rows, ''); };
  section(t('topic.covers'), k.subtopics.map((s) => `- ${s.title}`));
  section(t('topic.where_to_study'), k.materials.map((m) => `- ${m.title ?? ''} — ${where(m, t)} (${t(`materials.status_${m.status}`)})`));
  section(t('topic.outcomes'), k.outcomes.map((o) => `- **${o.code}**${o.level ? ` (${levelWord(o.level, t)})` : ''}: ${o.description}`));
  section(t('topic.labs'), k.practicals.map((p) => `- ${p.text}`));
  section(t('details.tools'), k.tools.map((x) => `- ${x}`));
  section(t('topic.books'), k.books.map((b) => `- ${b.text}`));
  section(t('details.kind_web'), k.web.map((w) => `- ${w.url ? `[${w.text}](${w.url})` : w.text}`));
  section(t('topic.sequence'), k.sequence.siblings.map((s, i) => `${i + 1}. ${s.id === (k.parent?.id ?? k.topic.id) ? `**${s.title}**` : s.title}`));
  lines.push(`_${t('topic.generated_note')}_`);
  return lines.join('\n');
}

function Because({ terms }: { terms: string[] }) {
  const { t } = useTranslation();
  return <span className="block text-xs text-nexora-text-secondary">{t('topic.because', { terms: terms.join(', ') })}</span>;
}

function Section({ icon, title, hint, children }: { icon: ReactNode; title: string; hint?: string; children: ReactNode }) {
  return (
    <Card className="print-break-avoid">
      <CardHeader icon={icon} title={title} description={hint} />
      <CardBody className="pt-2 text-sm">{children}</CardBody>
    </Card>
  );
}

export function TopicPage() {
  const { t } = useTranslation();
  const { notify } = useToast();
  const { subjectId = '', topicId = '' } = useParams();
  const query = useTopicKnowledge(topicId);
  const progress = useTopicProgress(subjectId);

  if (query.isLoading) return <div className="space-y-4"><Skeleton className="h-20" /><Skeleton className="h-64" /></div>;
  if (query.isError || !query.data) return <ErrorState error={query.error} onRetry={() => void query.refetch()} />;
  const k = query.data;
  const none = <p className="text-nexora-text-secondary">{t('topic.none')}</p>;

  const download = () => {
    const blob = new Blob([topicMarkdown(k, t)], { type: 'text/markdown;charset=utf-8' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `${k.topic.title.replace(/[^\w\- ]+/g, '').trim().replace(/\s+/g, '_') || 'topic'}.md`;
    a.click();
    URL.revokeObjectURL(a.href);
  };

  return (
    <article className="space-y-6">
      <div className="no-print flex flex-wrap items-center justify-between gap-2">
        <Link to={`/subjects/${k.subject.id}?tab=syllabus`} className="inline-flex items-center gap-1 text-sm text-nexora-primary hover:underline">
          <ArrowLeft className="w-4 h-4" aria-hidden /> {k.subject.name}
        </Link>
        <div className="flex gap-2">
          <Button size="sm" variant="secondary" icon={<Printer className="w-4 h-4" aria-hidden />} onClick={() => window.print()}>
            {t('topic.download_pdf')}
          </Button>
          <Button size="sm" variant="secondary" icon={<Download className="w-4 h-4" aria-hidden />} onClick={download}>
            {t('topic.download_md')}
          </Button>
        </div>
      </div>

      <header className="space-y-2">
        <p className="text-xs font-medium uppercase tracking-wide text-nexora-primary">
          {k.subject.name}{k.subject.code ? ` · ${k.subject.code}` : ''} · {t('syllabus.unit')} {k.unit.number}: {k.unit.title}
        </p>
        <h1 className="text-2xl font-semibold text-nexora-text-main">{k.topic.title}</h1>
        {k.parent && <p className="text-sm text-nexora-text-secondary">{t('topic.part_of', { topic: k.parent.title })}</p>}
        <div className="flex flex-wrap items-center gap-2 text-sm">
          <Badge>{t('topic.position', { n: k.sequence.position, total: k.unit.topic_count })}</Badge>
          {k.unit.hours ? <Badge>{t('syllabus.hours', { count: k.unit.hours })} · {t('topic.unit_total')}</Badge> : null}
          {!k.syllabus.is_active && <Badge tone="warning">{t('topic.old_version', { n: k.syllabus.version_no })}</Badge>}
          <label className="no-print ml-auto flex items-center gap-2 text-xs text-nexora-text-secondary">
            {t('topic.my_status')}
            <Select className="w-40" value={k.topic.status} disabled={!k.syllabus.is_active}
                    onChange={(e) => progress.mutate({ topicId: k.topic.id, status: e.target.value as TopicStatus }, {
                      onSuccess: () => void query.refetch(),
                      onError: (err) => notify({ kind: 'error', title: t('subject.progress_failed'), description: (err as Error).message }),
                    })}>
              {(['not_started', 'in_progress', 'completed'] as const).map((s) => <option key={s} value={s}>{t(`syllabus.status_${s}`)}</option>)}
            </Select>
          </label>
        </div>
        {k.key_terms.length > 0 && (
          <p className="text-xs text-nexora-text-secondary">{t('topic.key_terms')}: {k.key_terms.join(' · ')}</p>
        )}
      </header>

      {k.gaps.includes('no_confirmed_material') && (
        <Alert tone="warning" title={t('topic.gap_material')}>
          <Link className="no-print underline" to={`/subjects/${k.subject.id}?tab=materials`}>{t('topic.gap_material_action')}</Link>
        </Alert>
      )}

      <div className="grid gap-6 lg:grid-cols-2">
        <Section icon={<ListTree className="w-5 h-5" aria-hidden />} title={t('topic.covers')} hint={t('topic.covers_hint')}>
          {k.subtopics.length ? (
            <ul className="list-disc space-y-0.5 pl-5">{k.subtopics.map((s) => (
              <li key={s.id}><Link className="text-nexora-primary hover:underline" to={`/subjects/${k.subject.id}/topics/${s.id}`}>{s.title}</Link></li>))}</ul>
          ) : <p className="text-nexora-text-secondary">{t('topic.no_subtopics')}</p>}
        </Section>

        <Section icon={<FileText className="w-5 h-5" aria-hidden />} title={t('topic.where_to_study')} hint={t('topic.where_hint')}>
          {k.materials.length ? (
            <ul className="space-y-2">{k.materials.map((m) => (
              <li key={m.mapping_id} className="flex items-start gap-2">
                {m.kind && <KindIcon kind={m.kind} className="mt-0.5 w-4 h-4" />}
                <span className="min-w-0 flex-1">
                  <Link className="font-medium text-nexora-primary hover:underline"
                        to={`/materials?open=${m.material_id}${m.location_from && m.location_kind === 'page' ? `&page=${m.location_from}` : ''}`}>
                    {m.title}
                  </Link>
                  <span className="block text-xs text-nexora-text-secondary">{where(m, t)}</span>
                </span>
                <Badge tone={m.status === 'verified' ? 'success' : 'warning'}>{t(`materials.status_${m.status}`)}</Badge>
              </li>))}</ul>
          ) : <p className="text-nexora-text-secondary">{t('topic.no_materials')}</p>}
        </Section>

        <Section icon={<Target className="w-5 h-5" aria-hidden />} title={t('topic.outcomes')}
                 hint={k.outcomes_basis === 'unit' ? t('topic.basis_unit') : t('topic.outcomes_hint')}>
          {k.outcomes.length ? (
            <ul className="space-y-2">{k.outcomes.map((o) => (
              <li key={o.code}>
                <span className="font-medium text-nexora-primary">{o.code}</span> {o.description}
                {o.level && <> <Badge tone="primary" title={o.level}>{levelWord(o.level, t)}</Badge></>}
                <Because terms={o.because} />
              </li>))}</ul>
          ) : none}
        </Section>

        <Section icon={<FlaskConical className="w-5 h-5" aria-hidden />} title={t('topic.labs')}
                 hint={k.practicals_basis === 'unit' ? t('topic.basis_unit') : t('topic.labs_hint')}>
          {k.practicals.length ? (
            <ul className="space-y-2">{k.practicals.map((p) => <li key={p.text}>{p.text}<Because terms={p.because} /></li>)}</ul>
          ) : none}
        </Section>

        <Section icon={<Wrench className="w-5 h-5" aria-hidden />} title={t('details.tools')} hint={t('topic.tools_hint')}>
          {k.tools.length ? <p>{k.tools.join(' · ')}</p> : none}
        </Section>

        <Section icon={<BookOpen className="w-5 h-5" aria-hidden />} title={t('topic.books')} hint={t('topic.books_hint')}>
          {k.books.length ? (
            <ul className="space-y-1">{k.books.map((b) => (
              <li key={b.text}><Badge>{t(`topic.kind_${b.kind}`)}</Badge> {b.text}</li>))}</ul>
          ) : none}
        </Section>

        {k.web.length > 0 && (
          <Section icon={<Globe className="w-5 h-5" aria-hidden />} title={t('details.kind_web')}>
            <ul className="space-y-1">{k.web.map((w) => (
              <li key={w.text}>{w.url
                ? <a href={w.url} target="_blank" rel="noopener noreferrer nofollow" className="break-all text-nexora-primary hover:underline">{w.text}</a>
                : w.text}</li>))}</ul>
          </Section>
        )}

        <Section icon={<Lightbulb className="w-5 h-5" aria-hidden />} title={t('topic.explanation')} hint={t('topic.explanation_hint')}>
          <p className="text-nexora-text-secondary">{t('topic.explanation_later')}</p>
        </Section>
      </div>

      <Card className="print-break-avoid">
        <CardHeader title={t('topic.sequence')} description={t('topic.sequence_hint')} />
        <CardBody className="pt-2">
          <ol className="list-decimal space-y-0.5 pl-5 text-sm">{k.sequence.siblings.map((s) => {
            const current = s.id === (k.parent?.id ?? k.topic.id);
            return <li key={s.id} className={current ? 'font-semibold text-nexora-text-main' : ''}>
              {current ? s.title : <Link className="text-nexora-primary hover:underline" to={`/subjects/${k.subject.id}/topics/${s.id}`}>{s.title}</Link>}
            </li>;
          })}</ol>
          <div className="no-print mt-4 flex flex-wrap justify-between gap-2">
            {k.sequence.previous ? (
              <Link className="inline-flex items-center gap-1 text-sm text-nexora-primary hover:underline" to={`/subjects/${k.subject.id}/topics/${k.sequence.previous.id}`}>
                <ArrowLeft className="w-4 h-4" aria-hidden /> {k.sequence.previous.title}
              </Link>) : <span />}
            {k.sequence.next && (
              <Link className="inline-flex items-center gap-1 text-sm text-nexora-primary hover:underline" to={`/subjects/${k.subject.id}/topics/${k.sequence.next.id}`}>
                {k.sequence.next.title} <ArrowRight className="w-4 h-4" aria-hidden />
              </Link>)}
          </div>
        </CardBody>
      </Card>
      <p className="text-xs text-nexora-text-secondary">{t('topic.generated_note')}</p>
    </article>
  );
}
