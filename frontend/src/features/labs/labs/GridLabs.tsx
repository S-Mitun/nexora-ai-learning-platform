/** Convolution on a small grid, and logic gates with a truth table. */
import { useMemo, useState } from 'react';
import { Alert, Button, Input, Select } from '../../../components/ui/primitives';
import { cn } from '../../../lib/cn';
import { convolve, convSteps, KERNELS, logicInputs, logicSteps, logicText, logicValue, maxPool, readLogic, relu, simplify, truthTable, type Gate, type Grid } from '../engine/data';
import { intBetween, newSeed, rng } from '../engine/rng';
import type { SpecDiagram } from '../engine/spec';
import { convTask, LOGIC_BY_LEVEL, logicTask, TASKS } from '../engine/tasks';
import { Diagram } from '../ui/Diagram';
import { LabFrame, type LabProps } from '../ui/LabFrame';
import { ParamControl, StepPlayer } from '../ui/parts';
import { useWords, Working } from '../ui/words';

// ---------------------------------------------------------------- convolution
function GridTable({ grid, lit, label, onEdit, shade, limit = 9 }: { grid: Grid; lit?: (r: number, c: number) => boolean; label: string; onEdit?: (g: Grid) => void; shade?: boolean; limit?: number }) {
  const big = Math.max(1, ...grid.flat().map(Math.abs));
  return (
    <div>
      <p className="mb-1 text-xs font-medium text-nexora-text-secondary">{label}</p>
      <table aria-label={label} className="border-collapse">
        <tbody>
          {grid.map((row, r) => (
            <tr key={r}>
              {row.map((x, c) => {
                const strength = Math.round((Math.abs(x) / big) * 70);
                return (
                  <td key={c} className={cn('h-10 w-10 border border-nexora-border text-center text-sm tabular-nums', lit?.(r, c) && 'outline outline-2 -outline-offset-2 outline-[#C2571A]')}
                      style={shade && x ? { backgroundColor: `color-mix(in srgb, ${x < 0 ? '#C2571A' : '#2F6DB5'} ${strength / 2}%, white)` } : undefined}>
                    {onEdit ? (
                      <input aria-label={`${label} ${r + 1}, ${c + 1}`} value={x} inputMode="numeric" className="h-full w-full bg-transparent text-center"
                             onChange={(e) => { const v = Number(e.target.value.replace(/[^0-9-]/g, '') || 0); if (Number.isInteger(v) && Math.abs(v) <= limit) onEdit(grid.map((q, i) => q.map((y, j) => (i === r && j === c ? v : y)))); }} />
                    ) : x}
                  </td>
                );
              })}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

const PLUS: Grid = [[0, 0, 1, 0, 0], [0, 0, 1, 0, 0], [1, 1, 1, 1, 1], [0, 0, 1, 0, 0], [0, 0, 1, 0, 0]];

export function ConvolutionLab({ level }: LabProps) {
  const { t, w } = useWords();
  const [grid, setGrid] = useState<Grid>(PLUS);
  const [kernel, setKernel] = useState<Grid>(KERNELS.vertical);
  const [stride, setStride] = useState(1);
  const [pad, setPad] = useState(0);
  const [at, setAt] = useState(0);
  const deep = level !== 'easy';
  const [s, p] = deep ? [stride, pad] : [1, 0];
  const { out, cells, padded } = useMemo(() => convolve(grid, kernel, s, p), [grid, kernel, s, p]);
  const index = Math.min(at, cells.length - 1);
  const cell = cells[index];
  const name = Object.keys(KERNELS).find((k) => JSON.stringify(KERNELS[k]) === JSON.stringify(kernel)) ?? '';
  const controls = (
    <div className="grid gap-4 sm:grid-cols-3">
      <div className="space-y-1">
        <label htmlFor="kernel" className="text-sm font-medium">{w('kernel')}</label>
        <Select id="kernel" value={name} onChange={(e) => e.target.value && setKernel(KERNELS[e.target.value])}>
          <option value="">{t('labs.own_kernel')}</option>
          {Object.keys(KERNELS).map((k) => <option key={k} value={k}>{w(`kernel_${k}`)}</option>)}
        </Select>
      </div>
      {deep && <ParamControl param={{ key: 's', label: w('stride'), min: 1, max: 2, step: 1, default: 1 }} value={stride} onChange={(v) => setStride(Math.round(v))} />}
      {deep && <ParamControl param={{ key: 'p', label: w('padding'), min: 0, max: 2, step: 1, default: 0 }} value={pad} onChange={(v) => setPad(Math.round(v))} />}
    </div>
  );
  const after = relu(out);
  return (
    <LabFrame labId="convolution" level={level} check={{ question: (r) => TASKS.convolution(level, r), guess: convTask(grid, kernel, Math.floor(cells.length / 2), s, p) }} parts={{
      see: <><div className="flex flex-wrap items-center gap-6"><GridTable grid={grid} label={w('grid')} shade /><span aria-hidden>×</span><GridTable grid={kernel} label={w('kernel')} shade /><span aria-hidden>→</span><GridTable grid={out} label={w('feature_map')} shade /></div><p className="text-sm">{t('labs.conv_rule')}</p></>,
      step: (
        <StepPlayer count={cells.length} index={index} onIndex={setAt} speed={1200}>
          <div className="flex flex-wrap items-start gap-6">
            <GridTable grid={padded} label={w('grid')} shade lit={(r, c) => r >= cell.row * s && r < cell.row * s + 3 && c >= cell.col * s && c < cell.col * s + 3} />
            <GridTable grid={kernel} label={w('kernel')} shade />
            <GridTable grid={out} label={w('feature_map')} shade lit={(r, c) => r === cell.row && c === cell.col} />
            <div className="min-w-[14rem] flex-1"><Working steps={convSteps(cell)} /></div>
          </div>
        </StepPlayer>
      ),
      try: (
        <>
          {controls}
          <div className="flex flex-wrap items-start gap-6">
            <div className="space-y-2">
              <GridTable grid={grid} label={w('grid')} shade onEdit={setGrid} />
              <Button size="sm" variant="secondary" onClick={() => { const r = rng(newSeed()); setGrid(PLUS.map((q) => q.map(() => intBetween(0, 5, r)))); }}>{t('labs.generate')}</Button>
            </div>
            <GridTable grid={kernel} label={w('kernel')} shade onEdit={setKernel} />
            <GridTable grid={out} label={w('feature_map')} shade />
            {deep && <GridTable grid={after} label="ReLU" shade />}
            {deep && after.length >= 2 && after[0].length >= 2 && <GridTable grid={maxPool(after)} label={w('max_pool')} shade />}
          </div>
          <p className="text-sm">{t('labs.conv_size', { n: grid.length, k: 3, p, s, out: out.length })}</p>
        </>
      ),
    }} />
  );
}

// ---------------------------------------------------------------- logic
/** The gates of an expression as a drawing: one box per gate, lit when its output is 1. */
function gateDiagram(g: Gate, v: Record<string, number>, out: string): { diagram: SpecDiagram; lit: string[] } {
  const nodes: SpecDiagram['nodes'] = [];
  const edges: SpecDiagram['edges'] = [];
  const lit: string[] = [];
  let n = 0;
  const go = (x: Gate): string => {
    const id = x.t === 'in' ? `in_${x.n}` : `g${(n += 1)}`;
    if (!nodes.some((q) => q.id === id)) {
      nodes.push({ id, label: x.t === 'in' ? `${x.n} = ${logicValue(x, v)}` : x.t === 'const' ? String(x.v) : `${x.t} = ${logicValue(x, v)}` });
      if (logicValue(x, v)) lit.push(id);
    }
    if (x.t !== 'in' && x.t !== 'const') {
      edges.push({ source: go(x.a), target: id, label: '' });
      if ('b' in x) edges.push({ source: go(x.b), target: id, label: '' });
    }
    return id;
  };
  const top = go(g);
  nodes.push({ id: 'out', label: `${out} = ${logicValue(g, v)}` });
  edges.push({ source: top, target: 'out', label: '' });
  if (logicValue(g, v)) lit.push('out');
  return { diagram: { kind: 'tree', nodes, edges }, lit };
}

export function LogicLab({ level }: LabProps) {
  const { t, w } = useWords();
  const [text, setText] = useState('(A AND B) OR C');
  const [good, setGood] = useState('(A AND B) OR C');
  const [bad, setBad] = useState(false);
  const [v, setV] = useState<Record<string, number>>({ A: 1, B: 0, C: 1, D: 0 });
  const [at, setAt] = useState(0);
  const type = (raw: string) => { setText(raw); try { readLogic(raw); setGood(raw); setBad(false); setAt(0); } catch { setBad(true); } };
  const g = useMemo(() => readLogic(good), [good]);
  const inputs = logicInputs(g);
  const table = useMemo(() => truthTable(g), [g]);
  const { diagram, lit } = gateDiagram(g, v, w('output'));
  const steps = logicSteps(g, v);
  const switches = (
    <div className="flex flex-wrap gap-2">
      {inputs.map((n) => <Button key={n} size="sm" variant={v[n] ? 'primary' : 'secondary'} aria-pressed={Boolean(v[n])} onClick={() => setV({ ...v, [n]: v[n] ? 0 : 1 })}>{n} = {v[n]}</Button>)}
    </div>
  );
  const entry = (
    <div className="space-y-2">
      <label htmlFor="logic" className="text-sm font-medium">{w('expression')}</label>
      <Input id="logic" value={text} maxLength={120} spellCheck={false} className="font-mono" aria-invalid={bad || undefined} onChange={(e) => type(e.target.value)} />
      <p className={bad ? 'text-xs text-nexora-danger' : 'text-xs text-nexora-text-secondary'}>{t(bad ? 'labs.no.logic' : 'labs.logic_hint')}</p>
      <div className="flex flex-wrap gap-1">{LOGIC_BY_LEVEL[level].map((e) => <Button key={e} size="sm" variant="secondary" className="font-mono" onClick={() => type(e)}>{e}</Button>)}</div>
    </div>
  );
  return (
    <LabFrame labId="logic" level={level} check={{ question: (r) => TASKS.logic(level, r), guess: steps.length ? logicTask(good, v) : undefined }} parts={{
      see: <>{switches}<Diagram diagram={diagram} lit={lit} label={logicText(g)} /><p className="text-sm">{t('labs.logic_rule')}</p></>,
      step: steps.length ? <>{switches}<StepPlayer count={steps.length} index={Math.min(at, steps.length - 1)} onIndex={setAt}><Working steps={steps} upTo={Math.min(at, steps.length - 1)} /></StepPlayer></> : <Alert>{t('labs.no.gates')}</Alert>,
      try: (
        <>
          {entry}{switches}
          <Diagram diagram={diagram} lit={lit} label={logicText(g)} />
          <table className="text-center text-sm" aria-label={t('labs.truth_table')}>
            <thead><tr className="border-b border-nexora-border">{inputs.map((n) => <th key={n} className="px-3 py-1 font-medium">{n}</th>)}<th className="px-3 font-medium">{w('output')}</th></tr></thead>
            <tbody>{table.rows.map((r, i) => <tr key={i} className={cn('border-b border-nexora-border', inputs.every((n) => r.v[n] === (v[n] ? 1 : 0)) && 'bg-nexora-surface-highlight font-semibold')}>{inputs.map((n) => <td key={n} className="px-3 py-0.5">{r.v[n]}</td>)}<td className="px-3">{r.out}</td></tr>)}</tbody>
          </table>
          {(level === 'difficult' || level === 'advanced') && <p className="text-sm">{t('labs.shortest')}: <code className="font-mono">{simplify(g)}</code></p>}
        </>
      ),
    }} />
  );
}
