/**
 * The topic's article — the core knowledge of a topic: an encyclopedia-depth explanation split into its parts,
 * written from the student's own materials first and Wikipedia second, every block showing its sources.
 * Built in the background (the page polls); cached per language; offers an update when material links change.
 */
import { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { BookOpenText, ChevronDown, ChevronRight, MessageCircleQuestion, RefreshCw, Sparkles } from 'lucide-react';
import { ARTICLE_LEVELS, type ArticleBlock, type ArticleLanguage, type ArticleLevel, type ArticleSource } from '../../types';
import { cn } from '../../lib/cn';
import { Alert, Badge, Button, Card, CardBody, CardHeader, Select, Skeleton, Textarea } from '../../components/ui/primitives';
import { Markdown } from '../../components/ui/Markdown';
import { useToast } from '../../components/ui/toast';
import { useAskTopic, useBuildArticle, useTopicArticle } from './hooks';

const LANGS: { value: ArticleLanguage; label: string }[] = [
  { value: 'en-IN', label: 'English' }, { value: 'ta-IN', label: 'தமிழ்' }, { value: 'te-IN', label: 'తెలుగు' }, { value: 'hi-IN', label: 'हिन्दी' },
];

/** "Deck · slides 11–14" / "Book · page 42" for a material source. */
function whereIn(s: ArticleSource, t: (k: string) => string): string {
  const unit = s.method === 'slide' ? t('materials.slide_short') : t('materials.page_short');
  return `${s.title} · ${unit} ${s.page}${s.page_to ? `–${s.page_to}` : ''}`;
}

function SourceChips({ ids, sources }: { ids: string[]; sources: ArticleSource[] }) {
  const { t } = useTranslation();
  if (!ids.length) return <Badge title={t('article.general_hint')}>{t('article.general')}</Badge>;
  return (
    <span className="inline-flex flex-wrap gap-1">
      {ids.map((id) => {
        const s = sources.find((x) => x.id === id);
        if (!s) return null;
        const label = s.kind === 'material' ? whereIn(s, t)
          : s.kind === 'paper' ? `${t('article.paper')}: ${s.title}${s.published ? ` (${s.published.slice(0, 4)})` : ''}` : s.title;
        return s.kind === 'material' ? (
          <Link key={id} to={`/materials?open=${s.material_id}${s.page ? `&page=${s.page}` : ''}`}
                className="rounded-full bg-[#E7F4EC] px-2 py-0.5 text-[11px] text-[#1F6B3B] hover:underline" title={s.excerpt}>
            {id} · {label}
          </Link>
        ) : (
          <a key={id} href={s.url} target="_blank" rel="noopener noreferrer nofollow" title={s.excerpt}
             className="rounded-full bg-nexora-surface-secondary px-2 py-0.5 text-[11px] text-nexora-primary hover:underline">
            {id} · {label}
          </a>
        );
      })}
    </span>
  );
}

function Block({ block, sources, level = 3 }: { block: ArticleBlock; sources: ArticleSource[]; level?: 3 | 4 }) {
  const Heading = level === 3 ? 'h3' : 'h4';
  return (
    <section className="print-break-avoid space-y-2" id={`a-${block.title.replace(/\W+/g, '-').toLowerCase()}`}>
      <Heading className={level === 3 ? 'text-base font-semibold text-nexora-text-main' : 'text-sm font-semibold text-nexora-text-main'}>{block.title}</Heading>
      <Markdown text={block.markdown} className="text-sm text-nexora-text-main" />
      <SourceChips ids={block.sources} sources={sources} />
    </section>
  );
}

function Part({ block, sources, open: initial }: { block: ArticleBlock; sources: ArticleSource[]; open: boolean }) {
  const [open, setOpen] = useState(initial);
  return (
    <li className="rounded-xl border border-nexora-border bg-white">
      <button type="button" aria-expanded={open} onClick={() => setOpen(!open)}
              className="no-print flex w-full items-center gap-2 px-4 py-3 text-left text-sm font-semibold text-nexora-text-main">
        {open ? <ChevronDown className="w-4 h-4" aria-hidden /> : <ChevronRight className="w-4 h-4" aria-hidden />}{block.title}
      </button>
      <div className={open ? 'border-t border-nexora-border px-4 py-3' : 'hidden print:block px-4 py-3'}>
        <Markdown text={block.markdown} className="text-sm text-nexora-text-main" />
        <div className="mt-2"><SourceChips ids={block.sources} sources={sources} /></div>
      </div>
    </li>
  );
}

function Reveal({ question, answer }: { question: string; answer: string }) {
  const { t } = useTranslation();
  const [shown, setShown] = useState(false);
  return (
    <li className="space-y-1">
      <p className="font-medium text-nexora-text-main">{question}</p>
      {shown ? <Markdown text={answer} className="text-nexora-text-secondary" />
        : <button type="button" className="no-print text-xs text-nexora-primary hover:underline" onClick={() => setShown(true)}>{t('article.show_answer')}</button>}
      {!shown && <p className="hidden print:block text-nexora-text-secondary">{answer}</p>}
    </li>
  );
}

/** Easy · Moderate · Difficult · Advanced — every level is its own article (and the tutor answers at that level). */
export function LevelPicker({ level, onChange }: { level: ArticleLevel; onChange: (l: ArticleLevel) => void }) {
  const { t } = useTranslation();
  return (
    <div className="no-print" role="radiogroup" aria-label={t('level.label')}>
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
        {ARTICLE_LEVELS.map((l) => (
          <button key={l} type="button" role="radio" aria-checked={level === l} onClick={() => onChange(l)}
                  className={cn('rounded-xl border px-3 py-2 text-left text-sm transition-colors',
                    level === l ? 'border-nexora-primary bg-nexora-surface-secondary' : 'border-nexora-border bg-white hover:bg-nexora-surface-secondary')}>
            <span className="block font-semibold text-nexora-text-main">{t(`level.${l}`)}</span>
            <span className="block text-xs text-nexora-text-secondary">{t(`level.${l}_hint`)}</span>
          </button>
        ))}
      </div>
    </div>
  );
}

export function TopicArticle({ topicId, level, onLevel }: { topicId: string; level: ArticleLevel; onLevel: (l: ArticleLevel) => void }) {
  const { t, i18n } = useTranslation();
  const { notify } = useToast();
  const [language, setLanguage] = useState<ArticleLanguage>(i18n.language === 'ta' ? 'ta-IN' : i18n.language === 'te' ? 'te-IN' : 'en-IN');
  const article = useTopicArticle(topicId, language, level);
  const build = useBuildArticle(topicId);
  const start = (refresh = false) => build.mutate({ language, level, refresh }, {
    onError: (e) => notify({ kind: 'error', title: t('article.failed'), description: (e as Error).message }),
  });
  const a = article.data;
  // The level you are looking at builds by itself (once per topic, level and language); other levels on demand.
  const autoStarted = useRef(new Set<string>());
  useEffect(() => {
    const key = `${topicId}:${level}:${language}`;
    if (a?.status === 'none' && !build.isPending && !autoStarted.current.has(key)) {
      autoStarted.current.add(key);
      start(false);
    }
  }, [a?.status, topicId, level, language]); // eslint-disable-line react-hooks/exhaustive-deps -- start is stable enough per render

  const header = (
    <>
    <CardHeader icon={<BookOpenText className="w-5 h-5" aria-hidden />} title={t('article.title')} description={t('article.subtitle')}
                action={(
                  <label className="no-print flex items-center gap-2 text-xs text-nexora-text-secondary">{t('ai.language')}
                    <Select className="w-32" value={language} onChange={(e) => setLanguage(e.target.value as ArticleLanguage)}>
                      {LANGS.map((l) => <option key={l.value} value={l.value}>{l.label}</option>)}
                    </Select>
                  </label>
                )} />
      <div className="px-6 pb-2"><LevelPicker level={level} onChange={onLevel} /></div>
    </>
  );

  if (article.isLoading) return <Card>{header}<CardBody><Skeleton className="h-40" /></CardBody></Card>;

  if (!a || a.status === 'none' || a.status === 'failed') {
    return (
      <Card>
        {header}
        <CardBody className="space-y-3 text-sm">
          {a?.status === 'failed' && <Alert tone="warning" title={t('article.failed')}>{a.error}</Alert>}
          <p className="text-nexora-text-secondary">{t('article.explain')}</p>
          <ul className="list-disc space-y-1 pl-5 text-nexora-text-secondary">
            <li>{t('article.how_1')}</li><li>{t('article.how_2')}</li><li>{t('article.how_3')}</li>
          </ul>
          <p className="text-xs text-nexora-text-secondary">{t(`level.${level}_how`)}</p>
          <Button icon={<Sparkles className="w-4 h-4" aria-hidden />} loading={build.isPending} onClick={() => start(a?.status === 'failed')}>
            {t('level.build', { level: t(`level.${level}`) })}{language !== 'en-IN' ? ` · ${LANGS.find((l) => l.value === language)?.label}` : ''}
          </Button>
        </CardBody>
      </Card>
    );
  }

  if (a.status === 'generating' && !a.content) {
    return (
      <Card>
        {header}
        <CardBody className="space-y-3">
          <p role="status" className="text-sm text-nexora-text-secondary">{language === 'en-IN' ? t('article.generating') : t('article.translating')}</p>
          <Skeleton className="h-6 w-2/3" /><Skeleton className="h-24" /><Skeleton className="h-24" />
        </CardBody>
      </Card>
    );
  }

  const c = a.content!;
  const sources = a.sources ?? [];
  const materialCount = sources.filter((s) => s.kind === 'material').length;
  return (
    <Card>
      {header}
      <CardBody className="space-y-6">
        {a.status === 'generating' && <Alert tone="primary" title={t('article.updating')}>{t('article.updating_hint')}</Alert>}
        {a.status === 'ready' && a.models?.deepening && <Alert tone="primary" title={t('article.deepening')}>{t('article.deepening_hint')}</Alert>}
        {a.status === 'ready' && !a.models?.deepening && (level === 'difficult' || level === 'advanced') && a.models?.deep_error && (
          <p className="no-print text-xs text-nexora-text-secondary">{t('article.deep_unavailable')}</p>
        )}
        {a.stale && (
          <Alert tone="warning" title={t('article.stale')}>
            <button type="button" className="no-print underline" onClick={() => start(true)}>{t('article.update')}</button>
          </Alert>
        )}
        <div className="rounded-xl bg-nexora-surface-secondary p-4 text-sm leading-relaxed text-nexora-text-main"><Markdown text={c.summary} /></div>
        <p className="text-xs text-nexora-text-secondary">
          {materialCount > 0 ? t('article.based_on', { materials: materialCount, open: sources.length - materialCount })
            : t('article.no_materials_used')}
          {' · '}{t('article.written_by', { model: a.models?.model ?? '' })}{a.models?.depth === 'compact' ? ` (${t('level.compact')})` : ''}
          {a.models?.translator ? ` · ${t('article.translated')}` : ''}
          {a.models?.level_check?.label && (
            <> · {t('level.check', { level: t(`level.${a.models.level_check.label}`) })}
              {a.models.level_check.rewritten ? ` (${t('level.rewritten')})` : ''}</>
          )}
        </p>

        <nav aria-label={t('article.contents')} className="no-print text-sm">
          <p className="font-medium text-nexora-text-main">{t('article.contents')}</p>
          <ol className="mt-1 list-decimal space-y-0.5 pl-5 text-nexora-primary">
            {c.sections.map((s) => <li key={s.title}><a href={`#a-${s.title.replace(/\W+/g, '-').toLowerCase()}`} className="hover:underline">{s.title}</a></li>)}
            {c.parts.length > 0 && <li><a href="#a-parts" className="hover:underline">{t('article.parts')}</a></li>}
          </ol>
        </nav>

        {c.sections.map((s) => <Block key={s.title} block={s} sources={sources} />)}

        {c.parts.length > 0 && (
          <section id="a-parts" className="space-y-2">
            <h3 className="text-base font-semibold text-nexora-text-main">{t('article.parts')}</h3>
            <p className="text-xs text-nexora-text-secondary">{t('article.parts_hint')}</p>
            <ul className="space-y-2">{c.parts.map((p, i) => <Part key={p.title} block={p} sources={sources} open={i === 0} />)}</ul>
            {c.missing_subtopics.length > 0 && (
              <p className="text-xs text-nexora-warning">{t('article.missing', { list: c.missing_subtopics.join(', ') })}</p>
            )}
          </section>
        )}

        {c.worked_example && <Block block={c.worked_example} sources={sources} />}

        {c.key_terms.length > 0 && (
          <section className="print-break-avoid">
            <h3 className="text-base font-semibold text-nexora-text-main">{t('article.key_terms')}</h3>
            <dl className="mt-2 grid gap-2 sm:grid-cols-2 text-sm">
              {c.key_terms.map((k) => (
                <div key={k.term} className="rounded-lg border border-nexora-border p-3">
                  <dt className="font-medium text-nexora-text-main">{k.term}</dt>
                  <dd className="text-nexora-text-secondary">{k.definition}</dd>
                </div>
              ))}
            </dl>
          </section>
        )}

        {c.misconceptions.length > 0 && (
          <section className="print-break-avoid text-sm">
            <h3 className="text-base font-semibold text-nexora-text-main">{t('article.misconceptions')}</h3>
            <ul className="mt-2 space-y-2">{c.misconceptions.map((m) => (
              <li key={m.mistake}><span className="text-nexora-danger">✗ {m.mistake}</span><br /><span className="text-[#1F6B3B]">✓ {m.correction}</span></li>))}</ul>
          </section>
        )}

        {c.applications.length > 0 && (
          <section className="print-break-avoid text-sm">
            <h3 className="text-base font-semibold text-nexora-text-main">{t('article.applications')}</h3>
            <ul className="mt-1 list-disc space-y-0.5 pl-5 text-nexora-text-main">{c.applications.map((x) => <li key={x}>{x}</li>)}</ul>
          </section>
        )}

        {c.from_your_materials.length > 0 && (
          <section className="print-break-avoid text-sm">
            <h3 className="text-base font-semibold text-nexora-text-main">{t('article.from_materials')}</h3>
            <ul className="mt-2 space-y-2">{c.from_your_materials.map((f) => (
              <li key={f.source} className="space-y-1"><SourceChips ids={[f.source]} sources={sources} /><p>{f.takeaway}</p></li>))}</ul>
          </section>
        )}

        {c.check_questions.length > 0 && (
          <section className="print-break-avoid text-sm">
            <h3 className="text-base font-semibold text-nexora-text-main">{t('article.check')}</h3>
            <ol className="mt-2 list-decimal space-y-3 pl-5">{c.check_questions.map((q) => <Reveal key={q.question} {...q} />)}</ol>
          </section>
        )}

        <section className="print-break-avoid text-xs text-nexora-text-secondary">
          <h3 className="text-sm font-semibold text-nexora-text-main">{t('article.sources')}</h3>
          <ul className="mt-1 space-y-0.5">{sources.map((s) => (
            <li key={s.id}><strong>{s.id}</strong> · {s.kind === 'material'
              ? `${whereIn(s, t)} · ${s.linked ? (s.confirmed ? t('article.linked_confirmed') : t('article.linked_review')) : t('article.suggested')}`
              : <>{s.title} — <a href={s.url} target="_blank" rel="noopener noreferrer nofollow" className="text-nexora-primary hover:underline">Wikipedia</a> ({s.license})</>}</li>))}</ul>
        </section>

        <div className="no-print flex justify-end">
          <Button size="sm" variant="ghost" icon={<RefreshCw className="w-3.5 h-3.5" aria-hidden />} loading={build.isPending} onClick={() => start(true)}>
            {t('article.rebuild')}
          </Button>
        </div>
      </CardBody>
    </Card>
  );
}

/** Ask anything about this topic — answered from the student's materials and the article, with sources. */
export function AskTopic({ topicId, level }: { topicId: string; level: ArticleLevel }) {
  const { t, i18n } = useTranslation();
  const ask = useAskTopic(topicId);
  const [question, setQuestion] = useState('');
  const language: ArticleLanguage = i18n.language === 'ta' ? 'ta-IN' : i18n.language === 'te' ? 'te-IN' : 'en-IN';
  const result = ask.data;
  return (
    <Card className="no-print">
      <CardHeader icon={<MessageCircleQuestion className="w-5 h-5" aria-hidden />} title={t('article.ask_title')} description={t('article.ask_hint')} />
      <CardBody className="space-y-3 text-sm">
        <Textarea aria-label={t('article.ask_title')} value={question} maxLength={1000} placeholder={t('article.ask_placeholder')}
                  onChange={(e) => setQuestion(e.target.value)} className="min-h-[4rem]" />
        <Button disabled={question.trim().length < 3} loading={ask.isPending} onClick={() => ask.mutate({ question: question.trim(), language, level })}>
          {t('article.ask')}
        </Button>
        {ask.isError && <Alert tone="warning">{(ask.error as Error).message}</Alert>}
        {result && (
          <div className="space-y-2 rounded-xl border border-nexora-border p-4">
            <Badge tone={result.grounded ? 'success' : 'warning'}>{result.grounded ? t('article.answer_grounded') : t('article.answer_general')}</Badge>
            <Markdown text={result.answer} className="text-nexora-text-main" />
            {result.sources.length > 0 && (
              <p className="text-xs text-nexora-text-secondary">{t('article.answer_sources')}: {result.sources.map((s) => (
                s.kind === 'material'
                  ? <Link key={s.id} className="mr-2 text-nexora-primary hover:underline" to={`/materials?open=${s.material_id}${s.page ? `&page=${s.page}` : ''}`}>{s.title} · {s.page}</Link>
                  : <span key={s.id} className="mr-2">{t('article.title')} › {s.title}</span>))}</p>
            )}
          </div>
        )}
      </CardBody>
    </Card>
  );
}
