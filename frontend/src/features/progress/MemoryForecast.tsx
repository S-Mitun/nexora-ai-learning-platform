/** Revision, Exam day: what will still be remembered on the exam date, with and without the planned reviews (as ranges),
 * and an honest check of such forecasts against the student's own past reviews. */
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { CalendarClock, Target } from 'lucide-react';
import { Alert, Button, Card, CardBody, CardHeader, ErrorState, Field, Input, ProgressBar, Select, Skeleton } from '../../components/ui/primitives';
import { cn } from '../../lib/cn';
import { useSubjects } from '../subjects/hooks';
import { percent } from './charts';
import { useMemoryForecast } from './hooks';
import type { MemoryForecast as Forecast, Spread } from './types';

function plusDays(iso: string, days: number): string {
  const d = new Date(`${iso}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

/** "31 to 38 of 50 cards" with the range drawn on one line from 0 to all cards. */
function Range({ title, spread, cards, strong }: { title: string; spread: Spread; cards: number; strong?: boolean }) {
  const { t } = useTranslation();
  const words = spread.low === spread.high ? t('memory.exactly', { n: spread.low, count: cards })
    : t('memory.between', { low: spread.low, high: spread.high, count: cards });
  const at = (n: number) => `${(n / Math.max(1, cards)) * 100}%`;
  return (
    <div className="rounded-xl border border-nexora-border p-4">
      <p className="text-sm text-nexora-text-secondary">{title}</p>
      <p className="mt-1 text-xl font-semibold text-nexora-text-main">{words}</p>
      <div className="relative mt-3 h-3 overflow-hidden rounded-full bg-nexora-surface-highlight" role="img" aria-label={`${title}: ${words}`}>
        <div className="absolute inset-y-0 min-w-[6px] rounded-full"
             style={{ left: at(spread.low), width: at(spread.high - spread.low), backgroundColor: strong ? '#2F6DB5' : '#526B84' }} />
      </div>
      <div className="mt-1 flex justify-between text-[11px] text-nexora-text-secondary" aria-hidden><span>0</span><span>{cards}</span></div>
    </div>
  );
}

function BackTest({ test }: { test: Forecast['back_test'] }) {
  const { t } = useTranslation();
  return (
    <Card>
      <CardHeader icon={<Target className="h-5 w-5" aria-hidden />} title={t('memory.check')} description={t('memory.check_text')} />
      <CardBody className="space-y-3 text-sm">
        {test.status === 'not_enough' ? (
          <>
            <p role="status">{t('memory.not_enough', { counted: test.counted, needed: test.needed })}</p>
            <ProgressBar value={test.counted} max={test.needed} label={t('memory.check')} />
          </>
        ) : (
          <>
            <p className="font-medium">{t(`memory.verdict_${test.verdict}`)}</p>
            <p>{t('memory.said_was', { said: percent(test.predicted), was: percent(test.happened), count: test.counted })}</p>
            <div className="overflow-x-auto">
              <table className="w-full min-w-[22rem] text-left">
                <thead><tr className="text-xs text-nexora-text-secondary">
                  {['band', 'said', 'was', 'reviews'].map((k) => <th key={k} scope="col" className="py-1 pr-3 font-medium">{t(`memory.col_${k}`)}</th>)}
                </tr></thead>
                <tbody className="divide-y divide-nexora-border">
                  {test.bands.map((b) => (
                    <tr key={b.from}>
                      <td className="py-1.5 pr-3">{percent(b.from)} - {percent(b.to)}</td>
                      {b.predicted === null
                        ? <td className="py-1.5 pr-3 text-xs text-nexora-text-secondary" colSpan={2}>{t('memory.band_few')}</td>
                        : <><td className="py-1.5 pr-3">{percent(b.predicted)}</td><td className="py-1.5 pr-3">{percent(b.happened)}</td></>}
                      <td className="py-1.5">{b.reviews}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </>
        )}
      </CardBody>
    </Card>
  );
}

/** `subjectId`: the hub's subject (Revision); without it the student picks one or all. */
export function MemoryForecast({ subjectId, onStart }: { subjectId?: string; onStart?: () => void }) {
  const { t, i18n } = useTranslation();
  const subjects = useSubjects();
  const [date, setDate] = useState('');
  const [picked, setPicked] = useState('');
  const subject = subjectId ?? picked;
  const result = useMemoryForecast(date || null, subject || undefined);
  const data = result.data;
  const f = data?.forecast;
  const day = (iso: string) => new Date(`${iso}T00:00:00Z`)
    .toLocaleDateString(i18n.language, { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' });
  const gain = f?.with && f.without ? Math.round(f.with.middle - f.without.middle) : 0;
  return (
    <div className="space-y-4">
      <Card>
        <CardHeader icon={<CalendarClock className="h-5 w-5" aria-hidden />} title={t('memory.title')} description={t('memory.text')} />
        <CardBody className="space-y-4">
          <div className="grid gap-3 sm:grid-cols-2 lg:max-w-2xl">
            <Field label={t('memory.exam_date')} hint={!date && data?.exam ? t('memory.from_plan', { date: day(data.exam) }) : undefined}>
              {(p) => <Input {...p} type="date" value={date || data?.exam || ''} min={data?.today}
                             max={data?.today ? plusDays(data.today, 365) : undefined} onChange={(e) => setDate(e.target.value)} />}
            </Field>
            {!subjectId && (
              <Field label={t('progress.filter_subject')}>
                {(p) => (
                  <Select {...p} value={picked} onChange={(e) => setPicked(e.target.value)}>
                    <option value="">{t('progress.all_subjects')}</option>
                    {subjects.data?.subjects.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
                  </Select>
                )}
              </Field>
            )}
          </div>
          {data?.exams && data.exams.length > 0 && (
            <div className="flex flex-wrap gap-2" role="group" aria-label={t('memory.your_exams')}>
              {data.exams.map((e) => (
                <Button key={`${e.title}-${e.date}`} size="sm" variant={data.exam === e.date ? 'primary' : 'secondary'}
                        aria-pressed={data.exam === e.date} onClick={() => setDate(e.date)}>
                  {e.title} · {day(e.date)}
                </Button>
              ))}
            </div>
          )}
          {result.isLoading && <Skeleton className="h-40" />}
          {result.isError && <ErrorState error={result.error} onRetry={() => void result.refetch()} />}
          {data && !data.exam && <p className="text-sm text-nexora-text-secondary">{t('memory.pick_date')}</p>}
          {data?.exam && f && f.cards === 0 && <Alert>{t('memory.no_reviewed', { count: f.new_cards })}</Alert>}
          {data?.exam && f?.without && f.with && (
            <div className={cn('space-y-4 transition-opacity', result.isPlaceholderData && 'opacity-60')}>
              <p className="text-sm">{t('memory.on_day', { date: day(data.exam) })}</p>
              <div className="grid gap-4 md:grid-cols-2">
                <Range title={t('memory.without')} spread={f.without} cards={f.cards} />
                <Range title={t('memory.with', { count: f.reviews })} spread={f.with} cards={f.cards} strong />
              </div>
              <p className="text-sm">{f.reviews === 0 ? t('memory.none_planned') : gain >= 1 ? t('memory.gain', { count: gain }) : t('memory.no_gain')}</p>
              <p className="text-xs text-nexora-text-secondary">
                {t('memory.range_means')}{f.new_cards > 0 ? ` ${t('memory.new_left_out', { count: f.new_cards })}` : ''}
              </p>
              {onStart && <Button onClick={onStart}>{t('revision.start')}</Button>}
            </div>
          )}
        </CardBody>
      </Card>
      {f && f.topics.length > 0 && (
        <Card>
          <CardHeader title={t('memory.by_topic')} />
          <CardBody className="overflow-x-auto">
            <table className="w-full min-w-[28rem] text-left text-sm">
              <thead><tr className="text-xs text-nexora-text-secondary">
                {['topic', 'without', 'with', 'cards'].map((k) => <th key={k} scope="col" className="py-1 pr-3 font-medium">{t(`memory.col_${k}`)}</th>)}
              </tr></thead>
              <tbody className="divide-y divide-nexora-border">
                {f.topics.map((x) => (
                  <tr key={x.topic_id}><td className="py-2 pr-3">{x.title}</td><td className="py-2 pr-3">{percent(x.without)}</td>
                    <td className="py-2 pr-3">{percent(x.with)}</td><td className="py-2">{x.cards}</td></tr>
                ))}
              </tbody>
            </table>
          </CardBody>
        </Card>
      )}
      {f && f.weakest.length > 0 && (
        <Card>
          <CardHeader title={t('memory.weakest')} />
          <CardBody>
            <ul className="divide-y divide-nexora-border text-sm">
              {f.weakest.map((c) => (
                <li key={c.id} className="flex flex-wrap items-baseline gap-x-3 gap-y-1 py-2">
                  <span className="min-w-0 flex-1 basis-60">{c.front}{c.title && <span className="text-xs text-nexora-text-secondary"> · {c.title}</span>}</span>
                  <span className="text-xs text-nexora-text-secondary">
                    {c.reviews === 0 ? t('memory.card_alone', { without: percent(c.without) })
                      : t('memory.card_line', { without: percent(c.without), low: percent(c.low), high: percent(c.high), count: c.reviews })}
                  </span>
                </li>
              ))}
            </ul>
          </CardBody>
        </Card>
      )}
      {data?.back_test && <BackTest test={data.back_test} />}
    </div>
  );
}
