/**
 * Topic knowledge view — one page per syllabus topic with everything Nexora knows about it, every link explained,
 * downloadable as PDF (print → Save as PDF) or Markdown. Opened by clicking a topic anywhere in the syllabus.
 */
import { Link, useParams } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import {
  ArrowLeft, ArrowRight, BookOpen, Download, FileText, FlaskConical, Globe, Languages, ListTree, Printer, Target,
  Volume2, Wrench,
} from 'lucide-react';
import { useEffect, useState, type ReactNode } from 'react';
import type { ArticleLevel, TopicArticle as TopicArticleData, TopicKnowledge, TopicStatus } from '../../types';
import { Alert, Badge, Button, Card, CardBody, CardHeader, ErrorState, Select, Skeleton } from '../../components/ui/primitives';
import { useToast } from '../../components/ui/toast';
import { KindIcon } from '../materials/parts';
import { useTopicKnowledge, useTopicProgress } from './hooks';
import { levelWord } from './syllabus';
import { AskTopic, TopicArticle } from '../knowledge/TopicArticle';
import { useTopicArticle } from '../knowledge/hooks';
import { type AiLanguage, useSpeak, useTranslate } from '../ai/hooks';

type T = (key: string, opts?: Record<string, unknown>) => string;

function where(m: TopicKnowledge['materials'][number], t: T): string {
  if (m.location_kind === 'document' || m.location_from === null) return t('materials.whole_document');
  const unit = m.location_kind === 'slide' ? t('materials.slide_short') : t('materials.page_short');
  return m.location_to && m.location_to !== m.location_from ? `${unit} ${m.location_from}–${m.location_to}` : `${unit} ${m.location_from}`;
}

/** Plain Markdown copy of the page (for sharing, printing elsewhere or keeping in notes). */
export function topicMarkdown(k: TopicKnowledge, t: T, article?: TopicArticleData | null): string {
  const lines = [
    `# ${k.topic.title}`,
    '',
    `${k.subject.name}${k.subject.code ? ` (${k.subject.code})` : ''} · ${t('syllabus.unit')} ${k.unit.number}: ${k.unit.title}`,
    '',
  ];
  const section = (title: string, rows: string[]) => { if (rows.length) lines.push(`## ${title}`, '', ...rows, ''); };
  const c = article?.status === 'ready' ? article.content : null;
  if (c) {
    const cite = (ids: string[]) => (ids.length ? ` _(${ids.join(', ')})_` : ` _(${t('article.general')})_`);
    lines.push(c.summary, '');
    c.sections.forEach((s) => lines.push(`## ${s.title}`, '', s.markdown + cite(s.sources), ''));
    if (c.parts.length) lines.push(`## ${t('article.parts')}`, '');
    c.parts.forEach((p) => lines.push(`### ${p.title}`, '', p.markdown + cite(p.sources), ''));
    if (c.worked_example) lines.push(`## ${c.worked_example.title}`, '', c.worked_example.markdown, '');
    section(t('article.key_terms'), c.key_terms.map((x) => `- **${x.term}**: ${x.definition}`));
    section(t('article.misconceptions'), c.misconceptions.map((m) => `- ✗ ${m.mistake} → ✓ ${m.correction}`));
    section(t('article.applications'), c.applications.map((x) => `- ${x}`));
    section(t('article.check'), c.check_questions.map((q, i) => `${i + 1}. ${q.question}\n   - ${q.answer}`));
    section(t('article.sources'), (article?.sources ?? []).map((src) => (src.kind === 'material'
      ? `- ${src.id}: ${src.title}, ${src.method === 'slide' ? 'slide' : 'page'} ${src.page}`
      : `- ${src.id}: ${src.title} — ${src.url} (${src.license})`)));
  }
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

/** The topic as plain sentences — what is translated and read aloud. */
export function topicPlainText(k: TopicKnowledge, t: T): string {
  const lines = [`${k.topic.title}.`, `${t('syllabus.unit')} ${k.unit.number}: ${k.unit.title}.`];
  if (k.subtopics.length) lines.push(`${t('topic.covers')}: ${k.subtopics.map((s) => s.title).join(', ')}.`);
  k.outcomes.forEach((o) => lines.push(`${o.code}: ${o.description}.`));
  if (k.practicals.length) lines.push(`${t('topic.labs')}: ${k.practicals.map((p) => p.text).join('; ')}.`);
  return lines.join('\n');
}

const LANGS: { value: AiLanguage; label: string }[] = [
  { value: 'en-IN', label: 'English' }, { value: 'ta-IN', label: 'தமிழ்' }, { value: 'te-IN', label: 'తెలుగు' }, { value: 'hi-IN', label: 'हिन्दी' },
];

/** Translate the topic (Sarvam) and read it aloud (Sarvam Bulbul) — for students who learn better in their own language. */
function LanguageTools({ k, extra }: { k: TopicKnowledge; extra?: string }) {
  const { t, i18n } = useTranslation();
  const { notify } = useToast();
  const translate = useTranslate();
  const speak = useSpeak();
  const [lang, setLang] = useState<AiLanguage>(i18n.language === 'ta' ? 'ta-IN' : i18n.language === 'te' ? 'te-IN' : 'en-IN');
  const [translated, setTranslated] = useState<{ lang: AiLanguage; text: string } | null>(null);
  const [audio, setAudio] = useState<string | null>(null);
  useEffect(() => () => { if (audio) URL.revokeObjectURL(audio); }, [audio]);
  const text = extra ? `${topicPlainText(k, t)}\n${extra}` : topicPlainText(k, t);
  const fail = (e: unknown) => notify({ kind: 'error', title: t('ai.failed'), description: (e as Error).message });

  const inLanguage = async (target: AiLanguage): Promise<string> => {
    if (target === 'en-IN') return text;
    if (translated?.lang === target) return translated.text;
    const out = await translate.mutateAsync({ text, target });
    setTranslated({ lang: target, text: out.text });
    return out.text;
  };
  const readAloud = () => inLanguage(lang)
    .then((spoken) => speak.mutateAsync({ text: spoken.slice(0, 2500), language: lang }))
    .then((url) => setAudio(url))
    .catch(fail);

  return (
    <div className="no-print flex flex-wrap items-center gap-2 rounded-xl border border-nexora-border bg-white p-3 text-sm">
      <Languages className="w-4 h-4 text-nexora-primary" aria-hidden />
      <label className="flex items-center gap-2">{t('ai.language')}
        <Select className="w-32" value={lang} onChange={(e) => setLang(e.target.value as AiLanguage)}>
          {LANGS.map((l) => <option key={l.value} value={l.value}>{l.label}</option>)}
        </Select>
      </label>
      {lang !== 'en-IN' && (
        <Button size="sm" variant="secondary" loading={translate.isPending} onClick={() => void inLanguage(lang).catch(fail)}>
          {t('ai.show_in', { language: LANGS.find((l) => l.value === lang)?.label })}
        </Button>
      )}
      <Button size="sm" variant="secondary" icon={<Volume2 className="w-4 h-4" aria-hidden />}
              loading={speak.isPending || translate.isPending} onClick={() => void readAloud()}>
        {t('ai.read_aloud')}
      </Button>
      {audio && <audio className="h-8" src={audio} controls autoPlay aria-label={t('ai.read_aloud')} />}
      <span className="w-full text-xs text-nexora-text-secondary">{t('ai.powered_by_sarvam')}</span>
      {translated && translated.lang === lang && (
        <div className="w-full whitespace-pre-line rounded-lg bg-nexora-surface-secondary p-3 text-nexora-text-main" lang={lang.slice(0, 2)}>
          {translated.text}
        </div>
      )}
    </div>
  );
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
  const [level, setLevel] = useState<ArticleLevel>('moderate');
  const article = useTopicArticle(topicId, 'en-IN', level);

  if (query.isLoading) return <div className="space-y-4"><Skeleton className="h-20" /><Skeleton className="h-64" /></div>;
  if (query.isError || !query.data) return <ErrorState error={query.error} onRetry={() => void query.refetch()} />;
  const k = query.data;
  const none = <p className="text-nexora-text-secondary">{t('topic.none')}</p>;

  const download = () => {
    const blob = new Blob([topicMarkdown(k, t, article.data)], { type: 'text/markdown;charset=utf-8' });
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

      <LanguageTools k={k} extra={article.data?.status === 'ready' ? article.data.content?.summary : undefined} />

      <TopicArticle topicId={k.topic.id} level={level} onLevel={setLevel} />

      <AskTopic topicId={k.topic.id} level={level} />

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
