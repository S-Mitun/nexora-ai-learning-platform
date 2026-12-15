/** Progress, mistakes: wrong ideas that came back, each next to the passage of the student's own file that corrects it,
 * with a few new questions on it; then which topics, kinds of question, levels and options keep going wrong. */
import { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { BookOpen, CheckCircle2, RotateCcw, XCircle } from 'lucide-react';
import { Badge, Button, buttonClass, Card, CardBody, CardHeader, EmptyState, ErrorState, Field, Select, Skeleton } from '../../components/ui/primitives';
import { Markdown } from '../../components/ui/Markdown';
import { useToast } from '../../components/ui/toast';
import { fileLink } from '../materials/links';
import { LevelBadge } from '../practice/QuestionView';
import { useSubjects } from '../subjects/hooks';
import { relativeTime } from '../workspace/activity';
import { Meter } from './charts';
import { usePatterns, useRepair } from './hooks';
import type { MistakeGroup, WrongIdea } from './types';
import { safeUrl } from '../../lib/safeUrl';

const NEW_QUESTIONS = [3, 4, 5] as const;

function Idea({ idea }: { idea: WrongIdea }) {
  const { t, i18n } = useTranslation();
  const { notify } = useToast();
  const navigate = useNavigate();
  const repair = useRepair();
  const [count, setCount] = useState<number>(4);
  const p = idea.passage;
  const text = (value: string) => (value === 'true' || value === 'false' ? t(`practice.${value}`) : value);
  return (
    <li className="rounded-xl border border-nexora-border p-4">
      <div className="flex flex-wrap items-center gap-2">
        <h3 className="min-w-0 flex-1 font-semibold text-nexora-text-main">{idea.topic || t('mistakes.no_topic')}</h3>
        <LevelBadge level={idea.level} />
        {idea.repaired ? <Badge tone="success"><CheckCircle2 className="h-3 w-3" aria-hidden />{t('mistakes.repaired')}</Badge>
          : <Badge tone="danger">{t('mistakes.wrong_times', { count: idea.times, asked: idea.asked })}</Badge>}
      </div>
      <div className="mt-3 grid gap-4 lg:grid-cols-2">
        <section aria-label={t('mistakes.you_wrote')}>
          <h4 className="flex items-center gap-1.5 text-sm font-medium text-nexora-text-main"><XCircle className="h-4 w-4 text-nexora-danger" aria-hidden />{t('mistakes.you_wrote')}</h4>
          <ul className="mt-2 space-y-3 text-sm">
            {idea.wrong.map((w) => (
              <li key={`${w.question_id}-${w.said}`} className="rounded-lg bg-nexora-surface-subtle p-3">
                <Markdown text={w.stem} className="text-sm" />
                <p className="mt-1"><span className="text-nexora-text-secondary">{t('mistakes.yours')}: </span><span className="text-nexora-danger">{text(w.said)}</span></p>
                <p><span className="text-nexora-text-secondary">{t('mistakes.right')}: </span><span className="text-nexora-success">{text(w.right)}</span></p>
                <p className="mt-1 text-xs text-nexora-text-secondary">{relativeTime(w.at, i18n.language)}{w.times > 1 ? ` · ${t('mistakes.times', { count: w.times })}` : ''}</p>
              </li>
            ))}
          </ul>
        </section>
        <section aria-label={t('mistakes.passage')}>
          <h4 className="flex items-center gap-1.5 text-sm font-medium text-nexora-text-main"><BookOpen className="h-4 w-4 text-nexora-primary" aria-hidden />{t('mistakes.passage')}</h4>
          <blockquote className="mt-2 rounded-lg border-l-4 border-nexora-primary bg-nexora-surface-subtle p-3 text-sm"><Markdown text={p.quote} className="text-sm" /></blockquote>
          <p className="mt-2 text-xs text-nexora-text-secondary">
            {p.grounding === 'general' && <Badge tone="warning" className="mr-1">{t('practice.general')}</Badge>}
            {p.material_id ? <Link className="underline hover:text-nexora-primary" to={fileLink(p.material_id, p.page_from)}>{p.title} · {t('practice.page', { page: p.page_from ?? 1 })}</Link>
              : safeUrl(p.url) ? <a className="underline hover:text-nexora-primary" href={safeUrl(p.url)} target="_blank" rel="noreferrer">{p.title}</a> : p.title}
            {p.license ? ` · ${p.license}` : ''}
          </p>
          <div className="mt-4 flex flex-wrap items-center gap-2">
            <Select aria-label={t('mistakes.how_many')} className="w-auto" value={count} onChange={(e) => setCount(Number(e.target.value))}>
              {NEW_QUESTIONS.map((n) => <option key={n} value={n}>{t('mistakes.new_questions', { count: n })}</option>)}
            </Select>
            <Button loading={repair.isPending} icon={<RotateCcw className="h-4 w-4" aria-hidden />}
                    onClick={() => repair.mutate({ question_id: idea.question_id, count, language: i18n.language }, {
                      onSuccess: (data) => navigate(`/practice/${data.set.id}`),
                      onError: (e) => notify({ kind: 'error', title: (e as Error).message }),
                    })}>
              {repair.isPending ? t('practice.making') : t('mistakes.practise')}
            </Button>
          </div>
        </section>
      </div>
    </li>
  );
}

/** Wrong answers per group. The bar is the share wrong; the words beside it say of how many. */
function Groups({ title, rows, name, empty }: { title: string; rows: MistakeGroup[]; name: (g: MistakeGroup) => string; empty: string }) {
  const { t } = useTranslation();
  return (
    <Card>
      <CardHeader title={title} />
      <CardBody>
        {rows.length === 0 ? <p className="text-sm text-nexora-text-secondary">{empty}</p> : (
          <ul className="space-y-3 text-sm">
            {rows.map((g) => (
              <li key={g.key}>
                <div className="mb-1 flex flex-wrap items-center gap-2">
                  <span className="min-w-0 flex-1 truncate" title={name(g)}>{name(g)}</span>
                  {g.stands_out && <Badge tone="warning">{t('mistakes.stands_out')}</Badge>}
                  <span className="text-xs text-nexora-text-secondary">{t('mistakes.wrong_of', { wrong: g.wrong, count: g.asked })}</span>
                </div>
                <Meter value={g.wrong} max={g.asked} label={`${name(g)}: ${t('mistakes.wrong_of', { wrong: g.wrong, count: g.asked })}`} color="#C2571A" />
              </li>
            ))}
          </ul>
        )}
      </CardBody>
    </Card>
  );
}

/** `subjectId`: the Progress hub's subject; without it the student picks one or all. */
export function Mistakes({ subjectId }: { subjectId?: string }) {
  const { t } = useTranslation();
  const subjects = useSubjects();
  const [picked, setPicked] = useState('');
  const subject = subjectId ?? picked;
  const patterns = usePatterns(subject || undefined);
  const data = patterns.data;
  return (
    <div className="space-y-4">
      {!subjectId && (
        <div className="max-w-sm">
          <Field label={t('progress.filter_subject')}>
            {(p) => (
              <Select {...p} value={picked} onChange={(e) => setPicked(e.target.value)}>
                <option value="">{t('progress.all_subjects')}</option>
                {subjects.data?.subjects.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
              </Select>
            )}
          </Field>
        </div>
      )}
      {patterns.isLoading && <Skeleton className="h-72" />}
      {patterns.isError && <ErrorState error={patterns.error} onRetry={() => void patterns.refetch()} />}
      {data?.by_type && (data.answers === 0 ? (
        <Card><EmptyState title={t('mistakes.none')} description={t('mistakes.none_text')} action={<Link to="/practice" className={buttonClass()}>{t('mistakes.go_practice')}</Link>} /></Card>
      ) : (
        <>
          <p className="text-sm text-nexora-text-secondary">{t('mistakes.summary', { wrong: data.wrong, count: data.answers })}</p>
          <Card>
            <CardHeader title={t('mistakes.ideas')} description={t('mistakes.ideas_text')} />
            <CardBody>
              {data.ideas.length === 0 ? <p className="text-sm text-nexora-text-secondary">{t('mistakes.no_ideas')}</p>
                : <ul className="space-y-4">{data.ideas.map((i) => <Idea key={i.key} idea={i} />)}</ul>}
            </CardBody>
          </Card>
          <div className="grid gap-4 lg:grid-cols-2">
            <Groups title={t('mistakes.by_topic')} rows={data.by_topic} name={(g) => g.title || t('mistakes.no_topic')} empty={t('mistakes.no_repeat')} />
            <Groups title={t('mistakes.by_type')} rows={data.by_type} name={(g) => t(`practice.t_${g.key}`)} empty={t('mistakes.no_repeat')} />
            <Groups title={t('mistakes.by_level')} rows={data.by_level} name={(g) => t(`practice.l_${g.key}`)} empty={t('mistakes.no_repeat')} />
            <Card>
              <CardHeader title={t('mistakes.options')} />
              <CardBody>
                {data.wrong_options.length === 0 ? <p className="text-sm text-nexora-text-secondary">{t('mistakes.no_repeat')}</p> : (
                  <ul className="space-y-2 text-sm">
                    {data.wrong_options.map((o) => (
                      <li key={o.text} className="flex flex-wrap items-baseline gap-2">
                        <span className="min-w-0 flex-1">“{o.text}”{o.topic ? <span className="text-xs text-nexora-text-secondary"> · {o.topic}</span> : null}</span>
                        <span className="text-xs text-nexora-text-secondary">{t('mistakes.picked', { count: o.times, questions: o.questions })}</span>
                      </li>
                    ))}
                  </ul>
                )}
              </CardBody>
            </Card>
          </div>
          <p className="text-xs text-nexora-text-secondary">{t('mistakes.stands_out_hint', { count: data.minimum })}</p>
        </>
      ))}
    </div>
  );
}
