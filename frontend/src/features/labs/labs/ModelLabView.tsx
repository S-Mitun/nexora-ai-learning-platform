/** One view for every lab made of formulas: the scene, the connections, the working, the sliders and the graph. */
import { useMemo, useState, type ReactNode } from 'react';
import { RotateCcw } from 'lucide-react';
import { Alert, Button, Input, Select } from '../../../components/ui/primitives';
import { names, parse, type Values } from '../engine/expr';
import { chainDiagram, changeTask, drawChange, drawQuestion, paramsAt, run, startValues, working, type ChangeTask, type ModelLab, type Run } from '../engine/model';
import { modelLab } from '../engine/modelLabs';
import { pick, type Rand } from '../engine/rng';
import type { Level, SpecQuestion } from '../engine/spec';
import { Diagram } from '../ui/Diagram';
import { LabFrame, type LabProps } from '../ui/LabFrame';
import { ParamControl, StepPlayer } from '../ui/parts';
import { Plot } from '../ui/Plot';
import { Results, useWords, Working } from '../ui/words';
import { SCENES } from './scenes';

function LabGraph({ lab, r, level, text }: { lab: ModelLab; r: Run; level: Level; text: string }) {
  const { w, axis } = useWords();
  const g = useMemo(() => lab.graph(r.env, level, text), [lab, r, level, text]);
  return <Plot label={`${axis(g.y)} · ${axis(g.x)}`} xLabel={axis(g.x)} yLabel={axis(g.y)} yRange={g.yRange} floor={g.floor}
               series={g.series.map((s) => ({ ...s, label: w(s.what) }))} marks={g.marks?.map((m) => ({ ...m, label: w(m.what) }))} />;
}

function Refused({ why }: { why: string }) {
  const { t } = useWords();
  return <Alert tone="warning">{t(`labs.no.${why}`)}</Alert>;
}

/** A formula the student types in our maths language. A mistake is explained; the last good formula stays in use. */
function FormulaBox({ lab, text, onText }: { lab: ModelLab; text: string; onText: (t: string) => void }) {
  const { t, w } = useWords();
  const [draft, setDraft] = useState(text);
  const [bad, setBad] = useState(false);
  const read = (raw: string) => {
    setDraft(raw);
    try {
      const only = [...names(parse(raw))].every((n) => n === 'x'); // the sliders' names are not for the student's formula
      setBad(!only);
      if (only) onText(raw);
    } catch { setBad(true); }
  };
  return (
    <div className="space-y-1">
      <label htmlFor="lab-formula" className="text-sm font-medium">{w(lab.text!.what)}</label>
      <Input id="lab-formula" value={draft} maxLength={120} spellCheck={false} aria-invalid={bad || undefined} onChange={(e) => read(e.target.value)} className="font-mono" />
      <p className={bad ? 'text-xs text-nexora-danger' : 'text-xs text-nexora-text-secondary'}>{t(bad ? 'labs.no.formula' : 'labs.no.formula_hint')}</p>
      <div className="flex flex-wrap gap-1">
        {lab.text!.presets.map((p) => <Button key={p} size="sm" variant="secondary" className="font-mono" onClick={() => read(p)}>{p}</Button>)}
      </div>
    </div>
  );
}

/** A designed lab may have nothing fair to ask (say, a result that is always zero): then nothing is asked. */
function maybe<T>(draw: () => T, topicLab: unknown): T | undefined {
  try { return draw(); } catch (err) { if (topicLab) return undefined; throw err; }
}

/** Half of the predictions in a designed lab are the ones its plan points at; the numbers are always ours. */
function fromPlan(lab: ModelLab, level: Level, planned: SpecQuestion[], rand: Rand): ChangeTask | undefined {
  if (!planned.length || rand() < 0.5) return undefined;
  const q = pick(planned, rand);
  return changeTask(lab, level, startValues(lab), '', q.param, q.start, q.end, q.output);
}

export function ModelLabView({ id, level }: LabProps & { id: string }) {
  return <FormulaLab lab={modelLab(id)!} level={level} />;
}

/** The sliders, graph, working and checks of one formula lab. A designed lab brings its own picture and steps. */
export function FormulaLab({ lab, level, topicLab, planned = [], see, step: ownStep }: LabProps & {
  lab: ModelLab; topicLab?: { id: string; title: string }; planned?: SpecQuestion[]; see?: ReactNode; step?: (r: Run) => ReactNode;
}) {
  const id = lab.id;
  const { t, w } = useWords();
  const [values, setValues] = useState<Values>(() => startValues(lab));
  const [text, setText] = useState(lab.text?.default ?? '');
  const [step, setStep] = useState(0);
  const r = useMemo(() => run(lab, level, values, text), [lab, level, values, text]);
  const shown = paramsAt(lab, level);
  const extra = useMemo(() => (r.refused ? [] : lab.extra?.(r.env, level, text) ?? []), [lab, level, r, text]);
  const last = r.chain[r.chain.length - 1];
  const steps = useMemo(() => r.chain.map((c) => working(r.chain, r.env, c.key).slice(-1)[0]), [r]);
  const diagram = useMemo(() => (r.refused ? null : chainDiagram(lab, level, r, w)), [lab, level, r, w]);
  const Scene = SCENES[id];
  const at = Math.min(step, Math.max(0, steps.length - 1));
  const set = (key: string, v: number) => setValues((old) => { const next = { ...old, [key]: v }; return lab.tidy ? lab.tidy(next) : next; });

  const controls = (
    <div className="space-y-4">
      {lab.text && <FormulaBox lab={lab} text={text} onText={setText} />}
      {shown.map((p) => (p.options ? (
        <div key={p.key} className="space-y-1">
          <label htmlFor={`lab-${p.key}`} className="text-sm font-medium">{w(p.what)}</label>
          <Select id={`lab-${p.key}`} value={values[p.key]} onChange={(e) => set(p.key, Number(e.target.value))}>
            {p.options.map((o) => <option key={o.value} value={o.value}>{w(o.what)}</option>)}
          </Select>
        </div>
      ) : <ParamControl key={p.key} param={{ ...p, label: w(p.what) }} value={values[p.key]} onChange={(v) => set(p.key, v)} />))}
      <Button size="sm" variant="ghost" icon={<RotateCcw className="h-4 w-4" aria-hidden />} onClick={() => { setValues(startValues(lab)); setText(lab.text?.default ?? ''); }}>{t('labs.reset')}</Button>
    </div>
  );
  const answer = r.refused ? <Refused why={r.refused} /> : <Results items={[...r.chain.map((c) => ({ what: c.what, value: r.env[c.key], unit: c.unit })), ...extra]} />;

  return (
    <LabFrame labId={id} level={level}
      check={{ question: (rand) => maybe(() => drawQuestion(lab, level, rand), topicLab), change: (rand) => maybe(() => fromPlan(lab, level, planned, rand) ?? drawChange(lab, level, rand), topicLab), topicLab }}
      parts={{
        see: (
          <>
            {see}
            {r.refused ? <Refused why={r.refused} /> : Scene ? <Scene env={r.env} /> : <LabGraph lab={lab} r={r} level={level} text={text} />}
            {diagram && !see && <div><h3 className="mb-2 text-sm font-semibold">{t('labs.connect')}</h3><Diagram diagram={diagram} label={t('labs.connect')} /></div>}
          </>
        ),
        step: r.refused ? <Refused why={r.refused} /> : ownStep ? ownStep(r) : (
          <div className="grid gap-5 lg:grid-cols-2">
            <StepPlayer count={steps.length} index={at} onIndex={setStep}><Working steps={steps} upTo={at} /></StepPlayer>
            {diagram && <Diagram diagram={diagram} lit={[r.chain[at]?.key ?? last.key]} label={t('labs.connect')} />}
          </div>
        ),
        try: (
          <div className="grid gap-6 lg:grid-cols-[minmax(15rem,1fr)_2fr]">
            {controls}
            <div className="min-w-0 space-y-4">
              {answer}
              {!r.refused && <LabGraph lab={lab} r={r} level={level} text={text} />}
              <p className="text-xs text-nexora-text-secondary">{t('labs.computed')}{id === 'probability' && ` ${t('labs.seed_hint')}`}</p>
            </div>
          </div>
        ),
      }} />
  );
}
