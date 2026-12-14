/** Worked number checker (25R): formula, given values with units and your answer. The value, the significant figures and
 * the unit are judged on their own, so you see which of them is off. */
import { useState, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { CheckCircle2, CircleAlert, MinusCircle, Plus, X, XCircle } from 'lucide-react';
import { Alert, Button, Card, CardBody, Field, IconButton, Input } from '../../components/ui/primitives';
import { Formula, useProblemText } from './parts';
import { previewFormula, problemOf, useChecker, type GivenValue, type NumberInput, type NumberResult } from './hooks';

const EMPTY: GivenValue = { symbol: '', value: '', unit: '', exact: false };
type Tone = 'good' | 'bad' | 'warn' | 'none';
const LOOK = {
  good: { icon: CheckCircle2, color: 'text-nexora-success' }, bad: { icon: XCircle, color: 'text-nexora-danger' },
  warn: { icon: CircleAlert, color: 'text-nexora-warning' }, none: { icon: MinusCircle, color: 'text-nexora-text-secondary' },
} as const;

function Verdict({ tone, title, children }: { tone: Tone; title: string; children: ReactNode }) {
  const { icon: Icon, color } = LOOK[tone];
  return (
    <li className="flex gap-3">
      <Icon className={`mt-0.5 h-5 w-5 shrink-0 ${color}`} aria-hidden />
      <div className="min-w-0 text-sm"><p className="font-medium">{title}</p><div>{children}</div></div>
    </li>
  );
}

const span = ([a, b]: [number, number]) => (a === b ? String(a) : `${a}-${b}`);

function Result({ r }: { r: NumberResult }) {
  const { t } = useTranslation();
  const { value, unit, figures, work } = r;
  const valueTone: Tone = value.status === 'right' ? 'good' : value.status === 'close' ? 'warn' : 'bad';
  const unitTone: Tone = unit.status === 'ok' ? 'good' : unit.status === 'not_given' ? 'none' : 'bad';
  const figureTone: Tone = figures.status === 'ok' ? 'good' : figures.status === 'not_needed' ? 'none' : 'warn';
  return (
    <Card>
      <CardBody className="space-y-4">
        <ul className="space-y-3">
          <Verdict tone={valueTone} title={t('checker.value')}>
            <p>{t(`checker.v_${value.status}`)}</p>
            {value.slip && <p>{t(`checker.slip_${value.slip}`)}</p>}
            {value.status !== 'right' && <p>{t('checker.right_is', { value: `${value.right} ${value.in}`.trim() })}</p>}
          </Verdict>
          <Verdict tone={figureTone} title={t('checker.figures')}>
            <p>{t(`checker.f_${figures.status}`, { yours: span(figures.yours), wanted: figures.wanted ? span(figures.wanted) : '' })}</p>
          </Verdict>
          <Verdict tone={unitTone} title={t('checker.unit')}>
            <p>{t(`checker.u_${unit.status}`, { wanted: unit.wanted || t('formulas.no_unit'), yours: unit.yours || t('formulas.no_unit'),
              names: (unit.missing ?? []).join(', '), where: unit.where, left: unit.left || t('formulas.no_unit'), right: unit.right || t('formulas.no_unit') })}</p>
          </Verdict>
        </ul>
        <section className="space-y-1 border-t border-nexora-border pt-3 text-sm">
          <h3 className="font-semibold">{t('checker.working')}</h3>
          <p><Formula latex={work.latex} /></p>
          <ul className="text-nexora-text-secondary">
            {work.values.map((v) => <li key={v.symbol}>{v.symbol} = {v.si} {v.si_unit}</li>)}
          </ul>
          {work.celsius.length > 0 && <p className="text-nexora-text-secondary">{t('checker.celsius', { names: work.celsius.join(', ') })}</p>}
          <p>{r.asked} = {work.result} {work.result_unit}</p>
        </section>
      </CardBody>
    </Card>
  );
}

export function NumberCheck({ subjectId, saved }: { subjectId?: string; saved?: { input: NumberInput; result: NumberResult } }) {
  const { t } = useTranslation();
  const problem = useProblemText();
  const { number } = useChecker();
  const [formula, setFormula] = useState(saved?.input.formula ?? '');
  const [values, setValues] = useState<GivenValue[]>(saved?.input.values.length ? saved.input.values : [EMPTY]);
  const [answer, setAnswer] = useState(saved?.input.answer ?? '');
  const [unit, setUnit] = useState(saved?.input.unit ?? '');
  const [result, setResult] = useState<NumberResult | null>(saved?.result ?? null);
  const change = (i: number, part: Partial<GivenValue>) => setValues((vs) => vs.map((v, j) => (j === i ? { ...v, ...part } : v)));
  const filled = values.filter((v) => v.symbol.trim() && v.value.trim());
  // The letters of the formula become the rows to fill in (the one alone on the left is what is asked).
  const listLetters = async () => {
    const asked = formula.split('=')[0]?.trim();
    const got = await previewFormula({ formula }).catch(() => null);
    const missing = (got?.names ?? []).filter((n) => n !== asked && !values.some((v) => v.symbol === n));
    if (missing.length) setValues((vs) => [...vs.filter((v) => v.symbol || v.value), ...missing.map((symbol) => ({ ...EMPTY, symbol }))]);
  };
  const run = () => {
    setResult(null);
    number.mutate({ formula: formula.trim(), values: filled, answer: answer.trim(), unit: unit.trim(), subject_id: subjectId ?? null }, { onSuccess: setResult });
  };
  const cannot = problemOf(number.error);
  return (
    <div className="grid grid-cols-[minmax(0,1fr)] gap-4 lg:grid-cols-2">
      <Card>
        <CardBody className="space-y-4">
          <Field label={t('checker.formula')} hint={t('checker.formula_hint')}>{(p) => (
            <Input {...p} className="font-mono" spellCheck={false} maxLength={400} value={formula} onChange={(e) => setFormula(e.target.value)}
              onBlur={() => { if (formula.includes('=')) void listLetters(); }} />
          )}</Field>
          <fieldset className="space-y-2">
            <legend className="text-sm font-medium">{t('checker.values')}</legend>
            {values.map((v, i) => (
              <div key={i} className="flex flex-wrap items-center gap-2">
                <Input className="w-20 font-mono" aria-label={t('checker.symbol_n', { n: i + 1 })} placeholder={t('checker.symbol')} maxLength={30} value={v.symbol} onChange={(e) => change(i, { symbol: e.target.value })} />
                <Input className="w-28" aria-label={t('checker.value_n', { n: i + 1 })} placeholder={t('checker.value')} maxLength={60} value={v.value} onChange={(e) => change(i, { value: e.target.value })} />
                <Input className="w-24" aria-label={t('checker.unit_n', { n: i + 1 })} placeholder={t('checker.unit')} maxLength={60} value={v.unit} onChange={(e) => change(i, { unit: e.target.value })} />
                <label className="flex items-center gap-1 text-xs text-nexora-text-secondary" title={t('checker.exact_hint')}>
                  <input type="checkbox" checked={v.exact} onChange={(e) => change(i, { exact: e.target.checked })} /> {t('checker.exact')}
                </label>
                <IconButton label={t('checker.remove_row', { n: i + 1 })} onClick={() => setValues((vs) => (vs.length > 1 ? vs.filter((_, j) => j !== i) : [EMPTY]))}><X className="h-4 w-4" aria-hidden /></IconButton>
              </div>
            ))}
            <Button size="sm" variant="ghost" icon={<Plus className="h-4 w-4" aria-hidden />} disabled={values.length >= 20} onClick={() => setValues((vs) => [...vs, EMPTY])}>{t('checker.add_value')}</Button>
          </fieldset>
          <div className="grid grid-cols-2 gap-3">
            <Field label={t('checker.answer')}>{(p) => <Input {...p} maxLength={60} value={answer} onChange={(e) => setAnswer(e.target.value)} />}</Field>
            <Field label={t('checker.answer_unit')} hint={t('checker.unit_hint')}>{(p) => <Input {...p} maxLength={60} value={unit} onChange={(e) => setUnit(e.target.value)} />}</Field>
          </div>
          <Button onClick={run} loading={number.isPending} disabled={!formula.trim() || !answer.trim()}>{t('checker.check')}</Button>
          {number.error && <Alert tone="danger">{cannot ? problem(cannot.code, cannot.detail) : number.error.message}</Alert>}
        </CardBody>
      </Card>
      {result && <Result r={result} />}
    </div>
  );
}
