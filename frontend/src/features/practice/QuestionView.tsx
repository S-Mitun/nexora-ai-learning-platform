/** One practice question: the controls to answer it (9 types) and, after submitting, the result with its explanation. */
import { useTranslation } from 'react-i18next';
import { ArrowDown, ArrowUp, BookOpen, CheckCircle2, CircleSlash, Globe, XCircle } from 'lucide-react';
import { Badge, IconButton, Input, Select, Textarea } from '../../components/ui/primitives';
import { Tooltip } from '../../components/ui/overlays';
import { Markdown } from '../../components/ui/Markdown';
import { cn } from '../../lib/cn';
import type { PracticeAnswer, PracticeQuestion } from '../../types';
import { safeUrl } from '../../lib/safeUrl';

export type Response = unknown;

const asList = (v: unknown): string[] => (Array.isArray(v) ? v.map(String) : []);
const asMap = (v: unknown): Record<string, string> =>
  (v && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, string>) : {});

/** The order a student sees the steps in before moving any (the shown order). */
export function startOrder(q: PracticeQuestion, response: Response): string[] {
  const shown = (q.data.items ?? []).map((i) => i.id);
  const given = asList(response);
  return given.length === shown.length && given.every((g) => shown.includes(g)) ? given : shown;
}

export function LevelBadge({ level }: { level: string }) {
  const { t } = useTranslation();
  const tone = level === 'easy' ? 'success' : level === 'advanced' ? 'danger' : level === 'difficult' ? 'warning' : 'primary';
  return <Badge tone={tone}>{t(`practice.l_${level}`)}</Badge>;
}

export function QuestionMeta({ q }: { q: PracticeQuestion }) {
  const { t } = useTranslation();
  return (
    <div className="flex flex-wrap items-center gap-2 text-xs">
      <LevelBadge level={q.level} />
      <Tooltip content={t('practice.skill', { skill: t(`practice.bloom_${q.bloom}`) })}>
        <span><Badge>{t(`practice.t_${q.type}`)}</Badge></span>
      </Tooltip>
      {q.grounding === 'general'
        ? <Tooltip content={t('practice.general_hint')}><span><Badge tone="warning"><Globe className="mr-1 inline h-3 w-3" aria-hidden />{t('practice.general')}</Badge></span></Tooltip>
        : <Badge tone="success"><BookOpen className="mr-1 inline h-3 w-3" aria-hidden />{t('practice.from_material')}</Badge>}
    </div>
  );
}

/** Answering controls. `onChange` gets the new response; nothing is graded here. */
export function AnswerInput({ q, response, onChange, disabled }: {
  q: PracticeQuestion; response: Response; onChange: (r: Response) => void; disabled?: boolean;
}) {
  const { t } = useTranslation();
  const name = `q-${q.id}`;
  if (q.type === 'single' || q.type === 'multi') {
    const picked = q.type === 'single' ? [String(response ?? '')] : asList(response);
    return (
      <fieldset className="space-y-2" disabled={disabled}>
        <legend className="mb-1 text-sm text-nexora-text-secondary">{t(q.type === 'single' ? 'practice.pick_one' : 'practice.pick_all')}</legend>
        {q.data.options?.map((o) => (
          <label key={o.id} className={cn('flex cursor-pointer items-start gap-3 rounded-lg border p-3 text-sm',
            picked.includes(o.id) ? 'border-nexora-primary bg-nexora-surface-highlight' : 'border-nexora-border hover:bg-nexora-surface-subtle')}>
            <input type={q.type === 'single' ? 'radio' : 'checkbox'} name={name} className="mt-0.5" checked={picked.includes(o.id)}
              onChange={(e) => onChange(q.type === 'single' ? o.id
                : e.target.checked ? [...picked, o.id].sort() : picked.filter((p) => p !== o.id))} />
            <span className="font-semibold">{o.id}.</span>
            <Markdown text={o.text} className="min-w-0 flex-1" />
          </label>
        ))}
      </fieldset>
    );
  }
  if (q.type === 'true_false') {
    return (
      <fieldset className="flex gap-3" disabled={disabled}>
        {[true, false].map((v) => (
          <label key={String(v)} className={cn('flex cursor-pointer items-center gap-2 rounded-lg border px-4 py-2 text-sm',
            response === v ? 'border-nexora-primary bg-nexora-surface-highlight' : 'border-nexora-border')}>
            <input type="radio" name={name} checked={response === v} onChange={() => onChange(v)} />
            {t(v ? 'practice.true' : 'practice.false')}
          </label>
        ))}
      </fieldset>
    );
  }
  if (q.type === 'fill_blank') {
    return <Input aria-label={t('practice.answer_here')} placeholder={t('practice.answer_here')} value={String(response ?? '')}
      maxLength={200} disabled={disabled} onChange={(e) => onChange(e.target.value)} />;
  }
  if (q.type === 'numerical') {
    return (
      <div className="flex items-center gap-2">
        <Input aria-label={t('practice.number_here')} placeholder={t('practice.number_here')} inputMode="decimal" className="max-w-xs"
          value={String(response ?? '')} disabled={disabled} onChange={(e) => onChange(e.target.value)} />
        {q.data.unit && <span className="text-sm text-nexora-text-secondary">{q.data.unit}</span>}
      </div>
    );
  }
  if (q.type === 'matching') {
    const given = asMap(response);
    return (
      <div className="space-y-2">
        {q.data.left?.map((l) => (
          <div key={l.id} className="grid items-center gap-2 sm:grid-cols-2">
            <span className="text-sm">{l.text}</span>
            <Select aria-label={`${t('practice.match_pick')}: ${l.text}`} value={given[l.id] ?? ''} disabled={disabled}
              onChange={(e) => onChange({ ...given, [l.id]: e.target.value })}>
              <option value="">{t('practice.match_pick')}</option>
              {q.data.right?.map((r) => <option key={r.id} value={r.id}>{r.text}</option>)}
            </Select>
          </div>
        ))}
      </div>
    );
  }
  if (q.type === 'ordering') {
    const order = startOrder(q, response);
    const text = Object.fromEntries((q.data.items ?? []).map((i) => [i.id, i.text]));
    const move = (i: number, by: number) => {
      const next = [...order];
      [next[i], next[i + by]] = [next[i + by], next[i]];
      onChange(next);
    };
    return (
      <div className="space-y-2">
        <p className="text-sm text-nexora-text-secondary">{t('practice.order_hint')}</p>
        <ol className="space-y-2">
          {order.map((id, i) => (
            <li key={id} className="flex items-center gap-2 rounded-lg border border-nexora-border p-2 text-sm">
              <span className="w-6 text-center font-semibold">{i + 1}</span>
              <span className="min-w-0 flex-1">{text[id]}</span>
              <IconButton label={`${t('practice.move_up')}: ${text[id]}`} disabled={disabled || i === 0} onClick={() => move(i, -1)}>
                <ArrowUp className="h-4 w-4" aria-hidden />
              </IconButton>
              <IconButton label={`${t('practice.move_down')}: ${text[id]}`} disabled={disabled || i === order.length - 1} onClick={() => move(i, 1)}>
                <ArrowDown className="h-4 w-4" aria-hidden />
              </IconButton>
            </li>
          ))}
        </ol>
      </div>
    );
  }
  return (
    <div className="space-y-1">
      <Textarea aria-label={t('practice.answer_here')} placeholder={t('practice.answer_here')} rows={q.type === 'long' ? 9 : 4}
        maxLength={6000} value={String(response ?? '')} disabled={disabled} onChange={(e) => onChange(e.target.value)} />
      {q.data.words && <p className="text-xs text-nexora-text-secondary">{t('practice.words_hint', { n: q.data.words })}</p>}
    </div>
  );
}

/** The right answer in words (after submitting). */
export function RightAnswer({ q }: { q: PracticeQuestion }) {
  const { t } = useTranslation();
  const a = q.answer;
  if (!a) return null;
  const option = (id: string) => q.data.options?.find((o) => o.id === id)?.text ?? id;
  let body: string;
  if (q.type === 'single' || q.type === 'multi') body = (a.correct ?? []).map((id) => `${id}. ${option(id)}`).join('\n\n');
  else if (q.type === 'true_false') body = t(a.value ? 'practice.true' : 'practice.false');
  else if (q.type === 'fill_blank') body = (a.accepted ?? []).join(' / ');
  else if (q.type === 'numerical') body = `${a.value}${q.data.unit ? ` ${q.data.unit}` : ''} ${t('practice.tolerance', { t: Number(a.tolerance ?? 0).toPrecision(2) })}`;
  else if (q.type === 'matching') {
    const right = Object.fromEntries((q.data.right ?? []).map((r) => [r.id, r.text]));
    body = (q.data.left ?? []).map((l) => `- ${l.text} → ${right[a.pairs?.[l.id] ?? ''] ?? ''}`).join('\n');
  } else if (q.type === 'ordering') {
    const text = Object.fromEntries((q.data.items ?? []).map((i) => [i.id, i.text]));
    body = (a.order ?? []).map((id, i) => `${i + 1}. ${text[id]}`).join('\n');
  } else body = a.model ?? '';
  return (
    <div>
      <p className="text-xs font-semibold uppercase tracking-wide text-nexora-text-secondary">{t('practice.right_answer')}</p>
      <Markdown text={body} className="text-sm" />
    </div>
  );
}

export function Verdict({ answer }: { answer?: PracticeAnswer }) {
  const { t } = useTranslation();
  if (!answer || answer.response === null || answer.response === undefined || answer.response === '') {
    return <span className="inline-flex items-center gap-1 text-sm text-nexora-text-secondary"><CircleSlash className="h-4 w-4" aria-hidden />{t('practice.not_answered')}</span>;
  }
  if (answer.graded_by === 'pending') return <Badge>{t('practice.pending', { n: 1 })}</Badge>;
  const score = answer.score ?? 0;
  if (answer.correct) return <span className="inline-flex items-center gap-1 text-sm font-medium text-nexora-success"><CheckCircle2 className="h-4 w-4" aria-hidden />{score < 0.999 ? t('practice.partly') : t('practice.correct')}</span>;
  return <span className="inline-flex items-center gap-1 text-sm font-medium text-nexora-danger"><XCircle className="h-4 w-4" aria-hidden />{score > 0 ? t('practice.partly') : t('practice.wrong')}</span>;
}

/** Explanation, rubric marks (with the student's own words that earned them) and the source it came from. */
export function Explained({ q, answer, onOpenSource }: {
  q: PracticeQuestion; answer?: PracticeAnswer; onOpenSource?: (materialId: string, page: number) => void;
}) {
  const { t } = useTranslation();
  const fb = answer?.feedback;
  return (
    <div className="space-y-3 rounded-lg bg-nexora-surface-subtle p-3">
      <RightAnswer q={q} />
      {q.explanation && (
        <div>
          <p className="text-xs font-semibold uppercase tracking-wide text-nexora-text-secondary">{t('practice.explanation')}</p>
          <Markdown text={q.explanation} className="text-sm" />
        </div>
      )}
      {fb?.points && fb.points.length > 0 && (
        <div>
          <p className="text-xs font-semibold uppercase tracking-wide text-nexora-text-secondary">{t('practice.rubric')}</p>
          <ul className="space-y-1 text-sm">
            {fb.points.map((p) => (
              <li key={p.point}>
                <span className={p.awarded ? 'text-nexora-success' : 'text-nexora-text-secondary'}>{t('practice.marks', { got: p.awarded, of: p.marks })}</span>
                {': '}{p.point}
                {p.quote && <span className="block text-xs italic text-nexora-text-secondary">{t('practice.your_words', { quote: p.quote })}</span>}
              </li>
            ))}
          </ul>
          {fb.feedback && <p className="mt-1 text-sm">{fb.feedback}</p>}
        </div>
      )}
      {q.sources.map((s) => (
        <p key={s.ref} className="text-xs text-nexora-text-secondary">
          {s.material_id && s.page_from && onOpenSource
            ? <button type="button" className="underline hover:text-nexora-primary" onClick={() => onOpenSource(s.material_id!, s.page_from!)}>
                {s.title} · {t('practice.page', { page: s.page_from })}</button>
            : s.url ? <a className="underline hover:text-nexora-primary" href={safeUrl(s.url)} target="_blank" rel="noreferrer">{s.title}</a>
              : <span>{s.title}</span>}
          {s.license && <span> · {s.license}</span>}
        </p>
      ))}
    </div>
  );
}
