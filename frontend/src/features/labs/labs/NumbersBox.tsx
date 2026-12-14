/** Numbers the student types, or new ones made from a seed that is shown (the same seed gives the same numbers). */
import { useEffect, useId, useState } from 'react';
import { Shuffle } from 'lucide-react';
import { Button, Input, Textarea } from '../../../components/ui/primitives';
import { newSeed, readNumbers } from '../engine/rng';
import { useWords } from '../ui/words';

const write = (a: number[]) => a.join(', ');

function Seed({ onSeed }: { onSeed: (seed: number) => void }) {
  const { t } = useWords();
  const [seed, setSeed] = useState<number | null>(null);
  return (
    <div className="flex flex-wrap items-center gap-2">
      <Button size="sm" variant="secondary" icon={<Shuffle className="h-3.5 w-3.5" aria-hidden />} onClick={() => { const s = newSeed(); setSeed(s); onSeed(s); }}>{t('labs.generate')}</Button>
      <label className="flex items-center gap-1 text-xs text-nexora-text-secondary" title={t('labs.seed_hint')}>
        {t('labs.seed')}
        <Input inputMode="numeric" className="h-8 w-20" value={seed ?? ''} onChange={(e) => {
          const s = Number(e.target.value);
          if (!e.target.value) setSeed(null);
          else if (Number.isInteger(s) && s > 0 && s <= 999999) { setSeed(s); onSeed(s); }
        }} />
      </label>
    </div>
  );
}

export function NumbersBox({ value, onChange, min, max, generate, label }: {
  value: number[]; onChange: (a: number[]) => void; min: number; max: number; generate?: (seed: number) => number[]; label?: string;
}) {
  const { t } = useWords();
  const id = useId();
  const [text, setText] = useState(write(value));
  const [bad, setBad] = useState(false);
  const now = write(value);
  useEffect(() => { setText((old) => (write(readNumbers(old, min, max) ?? []) === now ? old : now)); setBad(false); }, [now, min, max]);
  const type = (raw: string) => {
    setText(raw);
    const a = readNumbers(raw, min, max);
    setBad(!a);
    if (a) onChange(a);
  };
  return (
    <div className="space-y-1">
      <label htmlFor={id} className="text-sm font-medium">{label ?? t('labs.your_numbers')}</label>
      <Input id={id} value={text} inputMode={max === 1 ? 'decimal' : 'text'} aria-invalid={bad || undefined} aria-describedby={`${id}-h`} onChange={(e) => type(e.target.value)} />
      {(bad || max > 1) && <p id={`${id}-h`} className={bad ? 'text-xs text-nexora-danger' : 'text-xs text-nexora-text-secondary'}>{bad ? t(max === 1 ? 'labs.q.need_number' : 'labs.bad_numbers', { min, max }) : t('labs.numbers_hint')}</p>}
      {generate && <Seed onSeed={(s) => onChange(generate(s))} />}
    </div>
  );
}

/** Rows of numbers, one row per line ("2.5, 2.4"). Every row needs the same number of columns. */
export function RowsBox({ value, onChange, minRows, maxRows, cols, generate }: {
  value: number[][]; onChange: (rows: number[][]) => void; minRows: number; maxRows: number; cols: [number, number]; generate: (seed: number) => number[][];
}) {
  const { t } = useWords();
  const id = useId();
  const now = value.map(write).join('\n');
  const [text, setText] = useState(now);
  const [bad, setBad] = useState(false);
  const read = (raw: string): number[][] | null => {
    const lines = raw.split('\n').filter((l) => l.trim());
    const rows = lines.map((l) => readNumbers(l, cols[0], cols[1]));
    if (rows.length < minRows || rows.length > maxRows || rows.some((r) => !r || r.length !== rows[0]?.length)) return null;
    return rows as number[][];
  };
  useEffect(() => { setText((old) => ((read(old) ?? []).map(write).join('\n') === now ? old : now)); setBad(false); }, [now]); // eslint-disable-line react-hooks/exhaustive-deps
  return (
    <div className="space-y-1">
      <label htmlFor={id} className="text-sm font-medium">{t('labs.your_rows')}</label>
      <Textarea id={id} rows={7} value={text} spellCheck={false} aria-invalid={bad || undefined} aria-describedby={`${id}-h`} className="font-mono"
                onChange={(e) => { setText(e.target.value); const rows = read(e.target.value); setBad(!rows); if (rows) onChange(rows); }} />
      <p id={`${id}-h`} className={bad ? 'text-xs text-nexora-danger' : 'text-xs text-nexora-text-secondary'}>{t(bad ? 'labs.bad_rows' : 'labs.rows_hint', { min: minRows, max: maxRows })}</p>
      <Seed onSeed={(s) => onChange(generate(s))} />
    </div>
  );
}
