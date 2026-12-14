/** Regression, k-means and PCA on numbers the student types, or draws with a seed that is shown. */
import { useMemo, useState } from 'react';
import { Alert } from '../../../components/ui/primitives';
import { descend, fitLine, fitSteps, kmeans, pca, type KStep, type Point } from '../engine/data';
import { num } from '../engine/expr';
import { normal, rng } from '../engine/rng';
import { clusterTask, fitTask, pcaSteps, seededPoints, TASKS } from '../engine/tasks';
import { LabFrame, type LabProps } from '../ui/LabFrame';
import { ParamControl, StepPlayer } from '../ui/parts';
import { COLORS, Plot } from '../ui/Plot';
import { Results, useWords, Working } from '../ui/words';
import { RowsBox } from './NumbersBox';

const asPoints = (rows: number[][]) => rows as Point[];
const ends = (p: Point[]): [number, number] => [Math.min(...p.map((q) => q[0])), Math.max(...p.map((q) => q[0]))];

// ---------------------------------------------------------------- regression
export function RegressionLab({ level }: LabProps) {
  const { t, w } = useWords();
  const [points, setPoints] = useState<Point[]>(() => seededPoints('line', 21, 10));
  const [x, setX] = useState(12);
  const [rate, setRate] = useState(0.01);
  const [at, setAt] = useState(0);
  const fit = useMemo(() => fitLine(points), [points]);
  const deep = level === 'difficult' || level === 'advanced';
  const down = useMemo(() => (deep ? descend(points, rate, 200) : []), [deep, points, rate]);
  const rows = <RowsBox value={points} onChange={(r) => setPoints(asPoints(r))} minRows={2} maxRows={40} cols={[2, 2]} generate={(s) => seededPoints('line', s, 12)} />;
  if (!fit) return <LabFrame labId="regression" level={level} parts={{ see: <Alert tone="warning">{t('labs.no.same_x')}</Alert>, step: null, try: rows }} />;
  const steps = fitSteps(fit);
  const [lo, hi] = ends([...points, [x, 0]]);
  const line = (from: number, to: number): [number, number][] => [from, to].map((q) => [q, fit.slope * q + fit.intercept]);
  const picture = (
    <Plot label={t('labs.fit_label', { slope: num(fit.slope), intercept: num(fit.intercept) })} xLabel="x" yLabel="y"
          series={[{ label: w('points'), points, dots: true, color: 1 }, { label: w('best_line'), points: line(lo, hi), color: 0 }]}
          marks={[{ x, y: fit.slope * x + fit.intercept, label: w('predicted_y') }]} />
  );
  return (
    <LabFrame labId="regression" level={level} check={{ question: (r) => TASKS.regression(level, r), guess: fitTask(points, 'predicted', x) }} parts={{
      see: <>{picture}<p className="text-sm">{t('labs.fit_rule')}</p></>,
      step: <StepPlayer count={steps.length} index={Math.min(at, steps.length - 1)} onIndex={setAt}><Working steps={steps} upTo={at} /></StepPlayer>,
      try: (
        <div className="grid gap-6 lg:grid-cols-[minmax(15rem,1fr)_2fr]">
          <div className="space-y-4">{rows}<ParamControl param={{ key: 'x', label: w('at_x'), min: -50, max: 100, step: 1, default: 12 }} value={x} onChange={setX} /></div>
          <div className="min-w-0 space-y-4">
            <Results items={[{ what: 'slope', value: fit.slope }, { what: 'intercept', value: fit.intercept }, { what: 'predicted_y', value: fit.slope * x + fit.intercept },
              ...(level === 'easy' ? [] : [{ what: 'correlation', value: fit.r }, { what: 'r_squared', value: fit.r ** 2 }]), ...(deep ? [{ what: 'sum_errors', value: fit.sse }] : [])]} />
            {picture}
            {deep && (
              <div className="space-y-3">
                <h3 className="text-sm font-semibold">{t('labs.descent')}</h3>
                <ParamControl param={{ key: 'rate', label: w('learning_rate'), min: 0.0005, max: 0.05, step: 0.0005, default: 0.01 }} value={rate} onChange={setRate} />
                <Plot label={w('mean_error')} xLabel={w('round')} yLabel={w('mean_error')} floor={0} yRange={[0, Math.max(1, (down[0]?.mse ?? 1) * 1.2)]} series={[{ label: w('mean_error'), points: down.map((d, i) => [i, d.mse]) }]} />
                <Results items={[{ what: 'slope', value: down.at(-1)!.m }, { what: 'intercept', value: down.at(-1)!.c }, { what: 'mean_error', value: down.at(-1)!.mse }, { what: 'best_error', value: fit.sse / fit.n }]} />
                {down.at(-1)!.mse > (down[0]?.mse ?? 0) && <Alert tone="warning">{t('labs.no.runaway')}</Alert>}
              </div>
            )}
          </div>
        </div>
      ),
    }} />
  );
}

// ---------------------------------------------------------------- k-means
function Groups({ points, step, label }: { points: Point[]; step: KStep; label: string }) {
  const { w } = useWords();
  return (
    <Plot label={label} xLabel="x" yLabel="y"
          series={step.centres.map((_, g) => ({ label: w('group_n', g + 1), color: g, dots: true, points: points.filter((_p, i) => step.groups[i] === g) }))}
          marks={step.centres.map((c, g) => ({ x: c[0], y: c[1], label: w('centre_n', g + 1) }))} />
  );
}
export function KmeansLab({ level }: LabProps) {
  const { t, w } = useWords();
  const [points, setPoints] = useState<Point[]>(() => seededPoints('groups', 8, 15));
  const [k, setK] = useState(3);
  const [at, setAt] = useState(0);
  const steps = useMemo(() => kmeans(points, k), [points, k]);
  const index = Math.min(at, steps.length - 1);
  const end = steps[steps.length - 1];
  const deep = level === 'difficult' || level === 'advanced';
  const elbow = useMemo(() => [1, 2, 3, 4].map((n): [number, number] => [n, kmeans(points, n).at(-1)!.inertia]), [points]);
  const pick = <ParamControl param={{ key: 'k', label: w('group_count'), min: 1, max: COLORS.length, step: 1, default: 3 }} value={k} onChange={(v) => { setK(Math.round(v)); setAt(0); }} />;
  return (
    <LabFrame labId="kmeans" level={level} check={{ question: (r) => TASKS.kmeans(level, r), guess: clusterTask(points, steps[0].centres, 'centre_x') }} parts={{
      see: <><Groups points={points} step={end} label={t('labs.part.see')} /><p className="text-sm">{t('labs.kmeans_rule')}</p></>,
      step: (
        <>
          {pick}
          <StepPlayer count={steps.length} index={index} onIndex={setAt} speed={1300} caption={t(`labs.trace.${steps[index].phase === 'assign' ? (index === steps.length - 1 ? 'k_done' : 'k_assign') : 'k_move'}`)}>
            <Groups points={points} step={steps[index]} label={t('labs.part.step')} />
          </StepPlayer>
          <Results items={[{ what: 'inertia', value: steps[index].inertia }]} />
        </>
      ),
      try: (
        <div className="grid gap-6 lg:grid-cols-[minmax(15rem,1fr)_2fr]">
          <div className="space-y-4"><RowsBox value={points} onChange={(r) => { setPoints(asPoints(r)); setAt(0); }} minRows={4} maxRows={60} cols={[2, 2]} generate={(s) => seededPoints('groups', s, 18)} />{pick}</div>
          <div className="min-w-0 space-y-4">
            <Results items={[{ what: 'inertia', value: end.inertia }, { what: 'rounds', value: Math.ceil(steps.length / 2) }]} />
            <Groups points={points} step={end} label={t('labs.part.try')} />
            {deep && <div><h3 className="mb-2 text-sm font-semibold">{t('labs.elbow')}</h3><Plot label={w('inertia')} xLabel={w('group_count')} yLabel={w('inertia')} floor={0} height={200} series={[{ label: w('inertia'), points: elbow }]} /></div>}
          </div>
        </div>
      ),
    }} />
  );
}

// ---------------------------------------------------------------- PCA
export function PcaLab({ level }: LabProps) {
  const { t, w } = useWords();
  const [rows, setRows] = useState<number[][]>([[2.5, 2.4], [0.5, 0.7], [2.2, 2.9], [1.9, 2.2], [3.1, 3.0], [2.3, 2.7], [2, 1.6], [1, 1.1], [1.5, 1.6], [1.1, 0.9]]);
  const [at, setAt] = useState(0);
  const p = useMemo(() => pca(rows), [rows]);
  const steps = useMemo(() => pcaSteps(rows), [rows]);
  const wide = level === 'difficult' || level === 'advanced';
  const box = (
    <RowsBox value={rows} onChange={setRows} minRows={3} maxRows={40} cols={[2, wide ? 4 : 2]} generate={(s) => {
      const r = rng(s);
      return Array.from({ length: 12 }, () => { const x = normal(r, 5, 2); return [x, 0.8 * x + normal(r, 1, 0.8), ...(wide ? [normal(r, 3, 1)] : [])].map((v) => Number(v.toFixed(1))); });
    }} />
  );
  if (!p) return <LabFrame labId="pca" level={level} parts={{ see: <Alert tone="warning">{t('labs.no.same_rows')}</Alert>, step: null, try: box }} />;
  const two = rows[0].length === 2;
  const axisLine = (i: number): [number, number][] => [-2, 2].map((s) => [p.means[0] + s * Math.sqrt(p.values[i]) * p.vectors[i][0], p.means[1] + s * Math.sqrt(p.values[i]) * p.vectors[i][1]]);
  const picture = two ? (
    <Plot label={t('labs.part.see')} xLabel="x" yLabel="y" series={[{ label: w('points'), points: asPoints(rows), dots: true, color: 1 },
      { label: w('component_n', 1), points: axisLine(0), color: 0 }, { label: w('component_n', 2), points: axisLine(1), color: 2 }]} />
  ) : <p className="text-sm">{t('labs.pca_wide', { n: rows[0].length })}</p>;
  const scores = <Plot label={w('scores')} xLabel={w('component_n', 1)} yLabel={w('component_n', 2)} height={240} series={[{ label: w('points'), points: p.scores.map((s) => [s[0], s[1]]), dots: true, color: 1 }]} />;
  return (
    <LabFrame labId="pca" level={level} check={{ question: (r) => TASKS.pca(level, r), guess: { given: [{ what: 'points', value: rows.map((r) => `(${r.join(', ')})`).join(' ') }], find: { what: 'share_n', n: 1, unit: '%' }, steps, answer: p.share[0] * 100 } }} parts={{
      see: <>{picture}<p className="text-sm">{t('labs.pca_rule')}</p></>,
      step: <StepPlayer count={steps.length} index={Math.min(at, steps.length - 1)} onIndex={setAt}><Working steps={steps} upTo={Math.min(at, steps.length - 1)} /></StepPlayer>,
      try: (
        <div className="grid gap-6 lg:grid-cols-[minmax(15rem,1fr)_2fr]">
          {box}
          <div className="min-w-0 space-y-4">
            <Results items={p.share.map((s, i) => ({ what: 'share_n', n: i + 1, value: s * 100, unit: '%' }))} />
            {picture}
            {level !== 'easy' && <><h3 className="text-sm font-semibold">{w('scores')}</h3>{scores}
              <ul className="space-y-1 text-sm tabular-nums">{p.vectors.map((v, i) => <li key={i}>{w('component_n', i + 1)}: ({v.map((c) => num(c, 3)).join(', ')})</li>)}</ul></>}
          </div>
        </div>
      ),
    }} />
  );
}
