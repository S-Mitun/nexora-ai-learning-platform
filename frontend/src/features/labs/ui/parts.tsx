/** Small parts every lab uses: the level picker, a parameter control, the step player and worked maths lines. */
import { useEffect, useId, useState, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { ChevronFirst, ChevronLast, ChevronLeft, ChevronRight, Pause, Play } from 'lucide-react';
import { IconButton, Input } from '../../../components/ui/primitives';
import { renderMath } from '../../../components/ui/mathLite';
import { cn } from '../../../lib/cn';
import { num } from '../engine/expr';
import { LEVELS, type Level } from '../engine/spec';

export function LevelPicker({ value, onChange }: { value: Level; onChange: (level: Level) => void }) {
  const { t } = useTranslation();
  return (
    <div role="radiogroup" aria-label={t('labs.ui.level')} className="flex flex-wrap gap-1.5">
      {LEVELS.map((l) => (
        <button key={l} type="button" role="radio" aria-checked={value === l} onClick={() => onChange(l)}
                className={cn('rounded-full border px-3 py-1 text-xs font-medium', value === l
                  ? 'border-nexora-primary bg-nexora-surface-highlight text-nexora-primary'
                  : 'border-nexora-border bg-white text-nexora-text-secondary hover:bg-nexora-surface-secondary')}>
          {t(`labs.level.${l}`)}
        </button>
      ))}
    </div>
  );
}

/** A maths line for reading: powers and lower marks are raised and lowered, nothing is run. */
export function MathLine({ children, className }: { children: string; className?: string }) {
  return <span className={cn('font-mono text-sm text-nexora-text-main', className)}>{renderMath(children, 'm')}</span>;
}

/** "12.5 m/s" with powers of ten written properly. */
export function Value({ value, unit, digits = 4 }: { value: number; unit?: string; digits?: number }) {
  return <span className="whitespace-nowrap tabular-nums">{renderMath(num(value, digits), 'v')}{unit && <> {renderMath(unit, 'u')}</>}</span>;
}

export interface ParamDef { key: string; label: string; unit?: string; min: number; max: number; step: number; default: number }

/** Slider and number box for one parameter. A value outside the range is refused and said so. */
export function ParamControl({ param, value, onChange }: { param: ParamDef; value: number; onChange: (v: number) => void }) {
  const { t } = useTranslation();
  const id = useId();
  const [text, setText] = useState(String(value));
  const [bad, setBad] = useState(false);
  useEffect(() => { setText((old) => (Number(old) === value ? old : String(value))); setBad(false); }, [value]);
  const type = (raw: string) => {
    setText(raw);
    const v = Number(raw);
    const ok = raw.trim() !== '' && Number.isFinite(v) && v >= param.min && v <= param.max;
    setBad(!ok);
    if (ok) onChange(v);
  };
  return (
    <div className="space-y-1">
      <div className="flex items-center justify-between gap-2">
        <label htmlFor={id} className="text-sm font-medium text-nexora-text-main">{param.label}</label>
        <span className="flex items-center gap-1 text-xs text-nexora-text-secondary">
          <Input id={id} inputMode="decimal" value={text} aria-invalid={bad || undefined} aria-describedby={`${id}-r`}
                 onChange={(e) => type(e.target.value)} className="h-8 w-20 text-right" />
          {param.unit && <span className="min-w-[2rem]">{renderMath(param.unit, 'pu')}</span>}
        </span>
      </div>
      <input type="range" aria-label={param.label} min={param.min} max={param.max} step={param.step} value={value}
             onChange={(e) => onChange(Number(e.target.value))} className="w-full accent-[#2F6DB5]" />
      <p id={`${id}-r`} className={cn('text-[11px]', bad ? 'text-nexora-danger' : 'text-nexora-text-secondary')}>
        {bad ? t('labs.ui.out_of_range', { min: num(param.min), max: num(param.max) }) : t('labs.ui.range', { min: num(param.min), max: num(param.max) })}
      </p>
    </div>
  );
}

/** First, back, play, next, last and a slider. `children` draws the current frame. */
export function StepPlayer({ count, index, onIndex, caption, children, speed = 900 }: {
  count: number; index: number; onIndex: (i: number) => void; caption?: ReactNode; children?: ReactNode; speed?: number;
}) {
  const { t } = useTranslation();
  const [playing, setPlaying] = useState(false);
  const last = count - 1;
  useEffect(() => {
    if (!playing) return undefined;
    if (index >= last) { setPlaying(false); return undefined; }
    const timer = window.setTimeout(() => onIndex(index + 1), speed);
    return () => window.clearTimeout(timer);
  }, [playing, index, last, onIndex, speed]);
  if (count === 0) return null;
  const go = (i: number) => { setPlaying(false); onIndex(Math.min(last, Math.max(0, i))); };
  return (
    <div className="space-y-3">
      {children}
      {caption && <div aria-live={playing ? 'off' : 'polite'} className="min-h-[2.5rem] text-sm text-nexora-text-main">{caption}</div>}
      <div className="flex flex-wrap items-center gap-1" role="group" aria-label={t('labs.ui.player')}>
        <IconButton label={t('labs.ui.first')} onClick={() => go(0)} disabled={index === 0}><ChevronFirst className="h-4 w-4" aria-hidden /></IconButton>
        <IconButton label={t('labs.ui.back')} onClick={() => go(index - 1)} disabled={index === 0}><ChevronLeft className="h-4 w-4" aria-hidden /></IconButton>
        <IconButton label={playing ? t('labs.ui.pause') : t('labs.ui.play')} variant="secondary" disabled={count < 2}
                    onClick={() => { if (!playing && index >= last) onIndex(0); setPlaying((p) => !p); }}>
          {playing ? <Pause className="h-4 w-4" aria-hidden /> : <Play className="h-4 w-4" aria-hidden />}
        </IconButton>
        <IconButton label={t('labs.ui.next')} onClick={() => go(index + 1)} disabled={index >= last}><ChevronRight className="h-4 w-4" aria-hidden /></IconButton>
        <IconButton label={t('labs.ui.last')} onClick={() => go(last)} disabled={index >= last}><ChevronLast className="h-4 w-4" aria-hidden /></IconButton>
        <input type="range" aria-label={t('labs.ui.step_slider')} min={0} max={last} value={index} onChange={(e) => go(Number(e.target.value))}
               className="min-w-[6rem] flex-1 accent-[#2F6DB5]" />
        <span className="text-xs tabular-nums text-nexora-text-secondary">{t('labs.ui.step_n', { n: index + 1, total: count })}</span>
      </div>
    </div>
  );
}
