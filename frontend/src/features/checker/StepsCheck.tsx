/** Derivation checker (25R): type the steps one per line; each is checked against the lines before it. Three honest
 * results: follows, does not follow (with numbers you can try yourself), could not verify (with the reason). */
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { CheckCircle2, CircleDot, HelpCircle, XCircle } from 'lucide-react';
import { Alert, Button, Card, CardBody, Field, Select, Textarea } from '../../components/ui/primitives';
import { cn } from '../../lib/cn';
import { AskWord, useProblemText } from './parts';
import { useChecker, type Assume, type StepRow, type StepsInput, type StepsResult, type Words } from './hooks';

const ASSUME: Assume[] = ['any', 'positive', 'not_zero', 'whole'];
const LOOK = {
  follows: { icon: CheckCircle2, color: 'text-nexora-success' }, fails: { icon: XCircle, color: 'text-nexora-danger' },
  unsure: { icon: HelpCircle, color: 'text-nexora-warning' }, start: { icon: CircleDot, color: 'text-nexora-text-secondary' },
} as const;

function Example({ row, assume, onAssume }: { row: StepRow; assume: Record<string, Assume>; onAssume: (a: Record<string, Assume>) => void }) {
  const { t } = useTranslation();
  const ex = row.example;
  if (!ex) return null;
  const values = Object.entries(ex.values);
  const isEquation = ex.before.length > 0 && !/^\s*[=≈]/.test(row.text) && row.text.includes('=');
  // A value the student may know to be impossible (a mass of 0, a negative radius): say so and check again.
  const odd = values.filter(([name, v]) => (assume[name] ?? 'any') === 'any' && /^[A-Za-z]\w*$/.test(name) && (v === '0' || v.startsWith('-')));
  return (
    <div className="mt-1 space-y-1 rounded-lg bg-nexora-danger-bg/40 p-3 text-sm">
      {values.length > 0 && <p>{t('checker.try_values', { values: values.map(([n, v]) => `${n} = ${v}`).join(', ') })}</p>}
      {ex.before.map((b, i) => (
        <p key={i} className="text-nexora-text-secondary">
          <code>{b.line}</code>: {b.sides.map((s) => `${s.left} = ${s.right}`).join(` ${t('checker.or')} `)}
        </p>
      ))}
      {ex.now.map((s, i) => (
        <p key={i}>{t(isEquation ? 'checker.this_line_sides' : 'checker.two_values', { left: s.left, right: s.right })}</p>
      ))}
      {odd.map(([name, v]) => (
        <Button key={name} size="sm" variant="secondary" className="mr-2"
          onClick={() => onAssume({ ...assume, [name]: v === '0' ? 'not_zero' : 'positive' })}>
          {t(v === '0' ? 'checker.cannot_be_zero' : 'checker.cannot_be_negative', { name })}
        </Button>
      ))}
    </div>
  );
}

function Row({ row, assume, onAssume, onWords }: {
  row: StepRow; assume: Record<string, Assume>; onAssume: (a: Record<string, Assume>) => void; onWords: (w: Words) => void;
}) {
  const { t } = useTranslation();
  const problem = useProblemText();
  const { icon: Icon, color } = LOOK[row.result];
  const why = row.result === 'unsure'
    ? (row.code ? problem(row.code, row.detail) : t(`checker.r_${row.reason}`, { n: row.tested ?? 0, defaultValue: t('checker.r_error') }))
    : row.reason === 'new_name' ? t('checker.r_new_name', { names: row.detail }) : '';
  return (
    <li className="flex gap-3 py-3">
      <Icon className={cn('mt-0.5 h-5 w-5 shrink-0', color)} aria-hidden />
      <div className="min-w-0 flex-1">
        <div className="flex flex-wrap items-baseline gap-x-3">
          <span className="text-xs text-nexora-text-secondary">{row.no}</span>
          <code className="min-w-0 break-words text-sm">{row.text}</code>
          <span className={cn('text-sm font-medium', color)}>{t(`checker.is_${row.result}`)}</span>
        </div>
        {row.read && <p className="text-xs text-nexora-text-secondary">{t('checker.read_as', { read: row.read })}</p>}
        {why && <p className="text-sm">{why}</p>}
        {row.code === 'ambiguous_name' && row.detail && <AskWord word={row.detail} onChoose={onWords} />}
        {row.note && <p className="text-sm text-nexora-text-secondary">{t(`checker.n_${row.note}`)}</p>}
        {row.conditions.length > 0 && (
          <p className="text-sm text-nexora-text-secondary">
            {t('checker.only_where', { list: row.conditions.map((c) => t(`checker.c_${c.kind}`, { x: c.text })).join(', ') })}
          </p>
        )}
        <Example row={row} assume={assume} onAssume={onAssume} />
      </div>
    </li>
  );
}

export function StepsCheck({ subjectId, saved }: { subjectId?: string; saved?: { input: StepsInput; result: StepsResult } }) {
  const { t } = useTranslation();
  const problem = useProblemText();
  const { steps } = useChecker();
  const [text, setText] = useState(saved?.input.lines.join('\n') ?? '');
  const [given, setGiven] = useState(saved?.input.givens.join('\n') ?? '');
  const [assume, setAssume] = useState<Record<string, Assume>>(saved?.input.assume ?? {});
  const [words, setWords] = useState<Words>(saved?.input.words ?? {});
  const [result, setResult] = useState<StepsResult | null>(saved?.result ?? null);
  const run = (over: { assume?: Record<string, Assume>; words?: Words } = {}) => {
    const body = { lines: text.split('\n'), givens: given.split('\n').filter((g) => g.trim()), assume: over.assume ?? assume, words: over.words ?? words };
    while (body.lines.length > 1 && !body.lines[body.lines.length - 1].trim()) body.lines.pop();
    steps.mutate({ ...body, subject_id: subjectId ?? null }, { onSuccess: setResult });
  };
  const pickAssume = (next: Record<string, Assume>) => { setAssume(next); run({ assume: next }); };
  const pickWords = (more: Words) => { const next = { ...words, ...more }; setWords(next); run({ words: next }); };
  return (
    <div className="grid grid-cols-[minmax(0,1fr)] gap-4 lg:grid-cols-2">
      <Card>
        <CardBody className="space-y-3">
          <Field label={t('checker.your_steps')} hint={t('checker.your_steps_hint')}>{(p) => (
            <Textarea {...p} rows={8} maxLength={12000} spellCheck={false} className="font-mono" value={text} onChange={(e) => setText(e.target.value)} />
          )}</Field>
          <Field label={t('checker.given')} hint={t('checker.given_hint')}>{(p) => (
            <Textarea {...p} rows={2} maxLength={4000} spellCheck={false} className="min-h-[3.5rem] font-mono" value={given} onChange={(e) => setGiven(e.target.value)} />
          )}</Field>
          <details className="text-sm">
            <summary className="cursor-pointer text-nexora-primary">{t('checker.how_to_type')}</summary>
            <dl className="mt-2 grid grid-cols-[auto_1fr] gap-x-4 gap-y-1 text-nexora-text-secondary">
              {(['mult', 'power', 'root', 'func', 'deriv', 'integral', 'limits', 'or'] as const).map((k) => (
                <div key={k} className="contents"><dt><code>{t(`checker.h_${k}_code`)}</code></dt><dd>{t(`checker.h_${k}`)}</dd></div>
              ))}
            </dl>
          </details>
          <div className="flex flex-wrap items-center gap-3">
            <Button onClick={() => run()} loading={steps.isPending} disabled={!text.trim()}>{t('checker.check')}</Button>
            {steps.isPending && <span role="status" className="text-sm text-nexora-text-secondary">{t('checker.checking')}</span>}
          </div>
          {steps.error && <Alert tone="danger">{steps.error.message}</Alert>}
        </CardBody>
      </Card>
      {result && (
        <Card>
          <CardBody className="space-y-3">
            <h3 className="text-sm font-semibold">{t(result.all_follow ? 'checker.all_follow' : 'checker.result')}</h3>
            {result.givens.filter((g) => g.code).map((g) => (
              <Alert key={g.no} tone="warning">{t('checker.given_unread', { line: g.text })} {problem(g.code, g.detail)}</Alert>
            ))}
            <ol className="divide-y divide-nexora-border">
              {result.lines.map((row) => <Row key={row.no} row={row} assume={assume} onAssume={pickAssume} onWords={pickWords} />)}
            </ol>
            {result.names.length > 0 && (
              <fieldset className="space-y-2 border-t border-nexora-border pt-3">
                <legend className="sr-only">{t('checker.names')}</legend>
                <p className="text-sm font-medium">{t('checker.names')}</p>
                <div className="grid gap-2 sm:grid-cols-2">
                  {result.names.map((name) => (
                    <label key={name} className="flex items-center gap-2 text-sm">
                      <code className="w-20 truncate">{name}</code>
                      <Select className="h-9" value={assume[name] ?? 'any'} onChange={(e) => pickAssume({ ...assume, [name]: e.target.value as Assume })}>
                        {ASSUME.map((a) => <option key={a} value={a}>{t(`checker.as_${a}`)}</option>)}
                      </Select>
                    </label>
                  ))}
                </div>
              </fieldset>
            )}
            <p className="text-xs text-nexora-text-secondary">{t('checker.how_checked')}</p>
          </CardBody>
        </Card>
      )}
    </div>
  );
}
