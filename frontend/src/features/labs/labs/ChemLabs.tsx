/** Balancing equations (exact whole numbers) and molecules drawn from SMILES with smiles-drawer. */
import { useEffect, useMemo, useRef, useState } from 'react';
import { CheckCircle2, CircleAlert } from 'lucide-react';
import { Alert, Button, Input, Select } from '../../../components/ui/primitives';
import { renderMath } from '../../../components/ui/mathLite';
import { balance, ChemError, EQUATIONS, equationText, hill, MASS, MOLECULES, readSmiles, type Balanced } from '../engine/chemistry';
import { balanceTask, massSteps, TASKS } from '../engine/tasks';
import { LabFrame, type LabProps } from '../ui/LabFrame';
import { StepPlayer } from '../ui/parts';
import { Results, useWords, Working } from '../ui/words';

/** "Fe2O3" → Fe₂O₃ and "MnO4^-" → MnO₄⁻ for renderMath. */
export const chemText = (s: string) => s.replace(/\^([0-9]*[+-])/g, '^{$1}').replace(/([A-Za-z)\]])([0-9]+)/g, '$1_{$2}');

function read<T>(fn: () => T): { ok: T; error: null } | { ok: null; error: ChemError } {
  try { return { ok: fn(), error: null }; } catch (e) { if (e instanceof ChemError) return { ok: null, error: e }; throw e; }
}

function AtomTable({ b, coefficients }: { b: Balanced; coefficients: number[] }) {
  const { t, w } = useWords();
  const side = (counts: number[], left: boolean) => counts.reduce((s, c, i) => ((i < b.left.length) === left ? s + c * coefficients[i] : s), 0);
  return (
    <table className="w-full max-w-md text-left text-sm">
      <thead><tr className="border-b border-nexora-border"><th className="py-1 font-medium">{w('element')}</th><th className="font-medium">{w('left_side')}</th><th className="font-medium">{w('right_side')}</th><th /></tr></thead>
      <tbody>
        {b.rows.map((r) => {
          const [l, q] = [side(r.counts, true), side(r.counts, false)];
          return (
            <tr key={r.element} className="border-b border-nexora-border">
              <td className="py-1">{r.element === 'charge' ? w('charge') : r.element}</td><td className="tabular-nums">{l}</td><td className="tabular-nums">{q}</td>
              <td>{l === q ? <CheckCircle2 className="h-4 w-4 text-nexora-success" aria-label={t('labs.equal')} /> : <CircleAlert className="h-4 w-4 text-nexora-warning" aria-label={t('labs.not_equal')} />}</td>
            </tr>
          );
        })}
      </tbody>
    </table>
  );
}

const LETTERS = 'abcdefghij';

export function BalanceLab({ level }: LabProps) {
  const { t, w } = useWords();
  const [text, setText] = useState(EQUATIONS.easy[4]);
  const [mine, setMine] = useState<number[]>([]);
  const [at, setAt] = useState(0);
  const got = useMemo(() => read(() => balance(text)), [text]);
  const b = got.ok;
  const names = b ? [...b.left, ...b.right] : [];
  const my = names.map((_, i) => mine[i] ?? 1);
  const choose = (v: string) => { setText(v); setMine([]); setAt(0); };
  const entry = (
    <div className="space-y-2">
      <label htmlFor="equation" className="text-sm font-medium">{w('equation')}</label>
      <Input id="equation" value={text} maxLength={200} spellCheck={false} className="font-mono" aria-invalid={got.error ? true : undefined} onChange={(e) => choose(e.target.value)} />
      <p className="text-xs text-nexora-text-secondary">{t('labs.equation_hint')}</p>
      <div className="flex flex-wrap gap-1">{EQUATIONS[level].map((e) => <Button key={e} size="sm" variant="secondary" onClick={() => choose(e)}>{renderMath(chemText(e.replace('->', '→')), 'e')}</Button>)}</div>
      {got.error && <Alert tone="warning">{t(`labs.chem.${got.error.code}`, { detail: got.error.detail })}</Alert>}
    </div>
  );
  if (!b) return <LabFrame labId="balance" level={level} parts={{ see: entry, step: null, try: entry }} />;
  const term = (i: number) => renderMath(chemText(names[i]), `t${i}`);
  // one equation per element in unknown numbers a, b, c ... : the system the computer solves exactly
  const lines = b.rows.map((r) => {
    const part = (left: boolean) => r.counts.flatMap((c, i) => (c !== 0 && (i < b.left.length) === left ? [`${c === 1 ? '' : c === -1 ? '-' : c}${LETTERS[i]}`] : [])).join(' + ').replace(/\+ -/g, '- ') || '0';
    return { element: r.element, text: `${part(true)} = ${part(false)}` };
  });
  const count = lines.length + 2;
  const index = Math.min(at, count - 1);
  return (
    <LabFrame labId="balance" level={level} check={{ question: (r) => TASKS.balance(level, r), guess: balanceTask(text, names.length - 1) }} parts={{
      see: (
        <>
          {entry}
          <p className="text-lg font-semibold">{renderMath(chemText(equationText(b)), 'eq')}</p>
          <AtomTable b={b} coefficients={b.coefficients} />
        </>
      ),
      step: (
        <StepPlayer count={count} index={index} onIndex={setAt} caption={index === 0 ? t('labs.balance_unknowns') : index < count - 1 ? t('labs.balance_row', { element: lines[index - 1].element === 'charge' ? w('charge') : lines[index - 1].element }) : t('labs.balance_solved')}>
          <p className="flex flex-wrap items-center gap-x-2 text-lg">
            {names.map((_, i) => <span key={i}>{i === b.left.length ? '→ ' : i > 0 ? '+ ' : ''}<b className="text-nexora-primary">{index === count - 1 ? b.coefficients[i] : LETTERS[i]}</b> {term(i)}</span>)}
          </p>
          <ul className="mt-3 space-y-1 font-mono text-sm">{lines.slice(0, index).map((l) => <li key={l.element}>{l.element === 'charge' ? w('charge') : l.element}: {l.text}</li>)}</ul>
        </StepPlayer>
      ),
      try: (
        <>
          {entry}
          <p className="text-sm font-medium">{t('labs.balance_yourself')}</p>
          <div className="flex flex-wrap items-center gap-2">
            {names.map((name, i) => (
              <span key={i} className="flex items-center gap-1.5">
                {i === b.left.length ? <span aria-hidden>→</span> : i > 0 && <span aria-hidden>+</span>}
                <Input type="number" min={1} max={99} className="h-9 w-16" aria-label={w('coefficient_of', name)} value={my[i]}
                       onChange={(e) => { const v = Math.round(Number(e.target.value)); setMine(my.map((x, j) => (j === i && v >= 1 && v <= 999 ? v : x))); }} />
                <span>{term(i)}</span>
              </span>
            ))}
          </div>
          <AtomTable b={b} coefficients={my} />
          {b.rows.every((r) => r.counts.reduce((s, c, i) => s + (i < b.left.length ? 1 : -1) * c * my[i], 0) === 0)
            ? <Alert tone="success">{t(my.every((x, i) => x === b.coefficients[i]) ? 'labs.balanced' : 'labs.balanced_not_smallest')}</Alert>
            : <p className="text-sm text-nexora-text-secondary">{t('labs.not_balanced_yet')}</p>}
        </>
      ),
    }} />
  );
}

// ---------------------------------------------------------------- molecules
function Molecule({ smiles, label }: { smiles: string; label: string }) {
  const { t } = useWords();
  const ref = useRef<SVGSVGElement>(null);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    let live = true;
    setFailed(false);
    void import('smiles-drawer').then(({ default: Smiles }) => {
      if (!live || !ref.current) return;
      const svg = ref.current;
      const drawer = new Smiles.SvgDrawer({ width: 420, height: 280, bondThickness: 1.4, fontSizeLarge: 8, fontSizeSmall: 5, padding: 24 });
      Smiles.parse(smiles, (tree: unknown) => {
        if (!live) return;
        while (svg.firstChild) svg.removeChild(svg.firstChild);
        try { drawer.draw(tree as never, svg as never, 'light'); } catch { setFailed(true); }
      }, () => live && setFailed(true));
    }).catch(() => live && setFailed(true));
    return () => { live = false; };
  }, [smiles]);
  return (
    <figure>
      <svg ref={ref} viewBox="0 0 420 280" role="img" aria-label={label} className={failed ? 'hidden' : 'mx-auto h-auto w-full max-w-md bg-white'} />
      {failed && <Alert tone="warning">{t('labs.chem.drawing')}</Alert>}
    </figure>
  );
}

export function MoleculeLab({ level }: LabProps) {
  const { t, w } = useWords();
  const [smiles, setSmiles] = useState('CCO');
  const [at, setAt] = useState(0);
  const got = useMemo(() => read(() => readSmiles(smiles)), [smiles]);
  const known = MOLECULES.find((m) => m.smiles === smiles);
  const entry = (
    <div className="grid gap-3 sm:grid-cols-2">
      <div className="space-y-1">
        <label htmlFor="molecule-pick" className="text-sm font-medium">{w('molecule')}</label>
        <Select id="molecule-pick" value={known?.smiles ?? ''} onChange={(e) => e.target.value && setSmiles(e.target.value)}>
          <option value="">{t('labs.own_molecule')}</option>
          {MOLECULES.map((m) => <option key={m.key} value={m.smiles}>{w(m.key)}</option>)}
        </Select>
      </div>
      <div className="space-y-1">
        <label htmlFor="molecule-smiles" className="text-sm font-medium">SMILES</label>
        <Input id="molecule-smiles" value={smiles} maxLength={200} spellCheck={false} className="font-mono" aria-invalid={got.error ? true : undefined} onChange={(e) => setSmiles(e.target.value)} />
      </div>
      {got.error && <Alert tone="warning" className="sm:col-span-2">{t(`labs.chem.${got.error.code}`, { detail: got.error.detail })}</Alert>}
      <p className="text-xs text-nexora-text-secondary sm:col-span-2">{t('labs.smiles_hint')}</p>
    </div>
  );
  if (!got.ok) return <LabFrame labId="molecule" level={level} parts={{ see: entry, step: null, try: entry }} />;
  const formula = hill(got.ok.atoms);
  const steps = massSteps(got.ok.atoms);
  const name = known ? w(known.key) : formula;
  const facts = (
    <>
      <p className="text-center text-lg font-semibold">{known && `${name}: `}{renderMath(chemText(formula), 'f')}</p>
      <Results items={[{ what: 'molar_mass', value: steps[steps.length - 1].value, unit: 'g/mol' }, { what: 'atom_count', value: Object.values(got.ok.atoms).reduce((a, c) => a + c, 0) },
        { what: 'ring_count', value: got.ok.rings }, ...(got.ok.charge ? [{ what: 'charge', value: got.ok.charge }] : [])]} />
    </>
  );
  return (
    <LabFrame labId="molecule" level={level} check={{ question: (r) => TASKS.molecule(level, r), guess: { given: [{ what: 'formula', value: chemText(formula) }, { what: 'atomic_masses', value: Object.keys(got.ok.atoms).map((el) => `${el} ${MASS[el]}`).join(', ') }], find: { what: 'molar_mass', unit: 'g/mol' }, steps, answer: steps[steps.length - 1].value } }} parts={{
      see: <><Molecule smiles={smiles} label={name} />{facts}</>,
      step: <StepPlayer count={steps.length} index={Math.min(at, steps.length - 1)} onIndex={setAt}><Working steps={steps} upTo={Math.min(at, steps.length - 1)} /></StepPlayer>,
      try: <>{entry}<Molecule smiles={smiles} label={name} />{facts}</>,
    }} />
  );
}
