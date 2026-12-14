/** One view for every lab made of formulas: the scene, the connections, the working, the sliders and the graph. */
import { useMemo, useState } from 'react';
import { RotateCcw } from 'lucide-react';
import { Alert, Button, Input, Select } from '../../../components/ui/primitives';
import { names, parse, type Values } from '../engine/expr';
import { chainDiagram, drawChange, drawQuestion, paramsAt, run, startValues, working, type ModelLab, type Run } from '../engine/model';
import { modelLab } from '../engine/modelLabs';
import type { Level } from '../engine/spec';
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

export function ModelLabView({ id, level }: LabProps & { id: string }) {
  const lab = modelLab(id)!;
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
      check={{ question: (rand) => drawQuestion(lab, level, rand), change: (rand) => drawChange(lab, level, rand) }}
      parts={{
        see: (
          <>
            {r.refused ? <Refused why={r.refused} /> : Scene ? <Scene env={r.env} /> : <LabGraph lab={lab} r={r} level={level} text={text} />}
            {diagram && <div><h3 className="mb-2 text-sm font-semibold">{t('labs.connect')}</h3><Diagram diagram={diagram} label={t('labs.connect')} /></div>}
          </>
        ),
        step: r.refused ? <Refused why={r.refused} /> : (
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
