/**
 * The step player of Explore (18R): play, pause, step, speed, keyboard. Every frame has its text on the page: one
 * sentence, the facts of the picture, the arithmetic at the higher levels, and all steps together as a list.
 * With "less motion" set on the computer, the in-between pictures of a movement are left out.
 */
import { useCallback, useEffect, useMemo, useState, type ComponentType, type KeyboardEvent } from 'react';
import { useTranslation } from 'react-i18next';
import { ChevronFirst, ChevronLast, ChevronLeft, ChevronRight, Pause, Play } from 'lucide-react';
import { IconButton } from '../../components/ui/primitives';
import { cn } from '../../lib/cn';
import { MathLine } from '../labs/ui/parts';
import type { Level } from '../labs/engine/spec';
import { forLevel, rank, type Frame } from './engine/frames';

export const SPEEDS = [0.5, 1, 2] as const;
const STILL_MS = 2600;  // time to read one sentence
const MOVE_MS = 90;

/** True when the student asked their computer for less motion. */
export function useLessMotion(): boolean {
  const query = '(prefers-reduced-motion: reduce)';
  const [less, setLess] = useState(() => typeof window.matchMedia === 'function' && window.matchMedia(query).matches);
  useEffect(() => {
    if (typeof window.matchMedia !== 'function') return undefined;
    const list = window.matchMedia(query);
    const read = () => setLess(list.matches);
    list.addEventListener?.('change', read);
    return () => list.removeEventListener?.('change', read);
  }, []);
  return less;
}

export function useFrameText() {
  const { t } = useTranslation();
  return useCallback((f: Frame) => ({
    say: t(`visuals.s.${f.say.key}`, f.say.values ?? {}),
    facts: (f.facts ?? []).map(([k, v]) => ({ key: k, name: t(`visuals.f.${k}`), value: v })),
  }), [t]);
}

export function Player<S>({ frames: all, level, View, title, start = 0, onStep }: {
  frames: Frame<S>[]; level: Level; View: ComponentType<{ state: S; label: string }>; title: string; start?: number; onStep?: (step: number) => void;
}) {
  const { t } = useTranslation();
  const less = useLessMotion();
  const text = useFrameText();
  const frames = useMemo(() => forLevel(all, level, less), [all, level, less]);
  const stills = useMemo(() => frames.flatMap((f, i) => (f.tween ? [] : [i])), [frames]);
  const [index, setIndex] = useState(() => stills[Math.min(start, stills.length - 1)] ?? 0);
  const [playing, setPlaying] = useState(false);
  const [speed, setSpeed] = useState<number>(1);
  const at = Math.min(index, frames.length - 1);
  const last = frames.length - 1;
  const step = stills.filter((i) => i <= at).length - 1;  // the last whole step reached

  useEffect(() => {
    if (!playing) return undefined;
    if (at >= last) { setPlaying(false); return undefined; }
    const timer = window.setTimeout(() => setIndex(at + 1), (frames[at].tween || frames[at + 1].tween ? (frames[at].tween ? MOVE_MS : STILL_MS / 2) : STILL_MS) / speed);
    return () => window.clearTimeout(timer);
  }, [playing, at, last, frames, speed]);
  useEffect(() => { onStep?.(step); }, [step, onStep]);

  if (!frames.length) return null;
  const go = (n: number) => { setPlaying(false); setIndex(stills[Math.min(stills.length - 1, Math.max(0, n))]); };
  const toggle = () => { if (!playing && at >= last) setIndex(0); setPlaying((p) => !p); };
  const back = () => go(frames[at].tween ? step : step - 1);
  const keys = (e: KeyboardEvent<HTMLElement>) => {
    const on = e.target as HTMLElement;
    if (on.closest('input, select, textarea, a, summary')) return;
    const act: Record<string, () => void> = { ArrowRight: () => go(step + 1), ArrowLeft: back, Home: () => go(0), End: () => go(stills.length - 1) };
    if (e.key === ' ' && !on.closest('button')) act[' '] = toggle;
    if (act[e.key]) { e.preventDefault(); act[e.key](); }
  };
  const frame = frames[at];
  const now = text(frame);
  return (
    <section aria-label={t('visuals.player.name', { title })} tabIndex={0} onKeyDown={keys}
             className="space-y-4 rounded-xl focus:outline-none focus-visible:ring-2 focus-visible:ring-nexora-focus">
      <View state={frame.state} label={`${title}. ${now.say}`} />
      <div aria-live={playing ? 'off' : 'polite'} aria-atomic className="space-y-2 rounded-xl bg-nexora-surface-subtle px-4 py-3">
        <p data-testid="caption" className="min-h-[1.5rem] text-sm font-medium text-nexora-text-main">{now.say}</p>
        {rank(level) >= 2 && frame.work && <p className="overflow-x-auto"><MathLine>{frame.work}</MathLine></p>}
        {now.facts.length > 0 && (
          <dl className="flex flex-wrap gap-x-5 gap-y-1 text-xs text-nexora-text-secondary">
            {now.facts.map((f) => <div key={f.key} className="flex gap-1"><dt>{f.name}:</dt><dd className="font-medium tabular-nums text-nexora-text-main">{f.value}</dd></div>)}
          </dl>
        )}
      </div>
      <div className="flex flex-wrap items-center gap-1" role="group" aria-label={t('visuals.player.controls')}>
        <IconButton label={t('visuals.player.first')} onClick={() => go(0)} disabled={at === 0}><ChevronFirst className="h-4 w-4" aria-hidden /></IconButton>
        <IconButton label={t('visuals.player.back')} onClick={back} disabled={at === 0}><ChevronLeft className="h-4 w-4" aria-hidden /></IconButton>
        <IconButton label={playing ? t('visuals.player.pause') : t('visuals.player.play')} variant="secondary" onClick={toggle} disabled={stills.length < 2}>
          {playing ? <Pause className="h-4 w-4" aria-hidden /> : <Play className="h-4 w-4" aria-hidden />}
        </IconButton>
        <IconButton label={t('visuals.player.next')} onClick={() => go(step + 1)} disabled={step >= stills.length - 1}><ChevronRight className="h-4 w-4" aria-hidden /></IconButton>
        <IconButton label={t('visuals.player.last')} onClick={() => go(stills.length - 1)} disabled={step >= stills.length - 1}><ChevronLast className="h-4 w-4" aria-hidden /></IconButton>
        <input type="range" aria-label={t('visuals.player.choose')} min={0} max={stills.length - 1} value={Math.max(0, step)} onChange={(e) => go(Number(e.target.value))}
               aria-valuetext={t('visuals.player.step_n', { n: step + 1, total: stills.length })} className="min-w-[6rem] flex-1 accent-[#2F6DB5]" />
        <span className="text-xs tabular-nums text-nexora-text-secondary">{t('visuals.player.step_n', { n: step + 1, total: stills.length })}</span>
        <div role="radiogroup" aria-label={t('visuals.player.speed')} className="ml-2 flex gap-1">
          {SPEEDS.map((s) => (
            <button key={s} type="button" role="radio" aria-checked={speed === s} onClick={() => setSpeed(s)}
                    className={cn('rounded-full border px-2 py-1 text-xs', speed === s ? 'border-nexora-primary bg-nexora-surface-highlight font-semibold text-nexora-primary' : 'border-nexora-border bg-white text-nexora-text-secondary')}>{s}×</button>
          ))}
        </div>
      </div>
      <p className="hidden text-xs text-nexora-text-secondary sm:block">{t('visuals.player.keys')}</p>
      <details className="text-sm text-nexora-text-secondary">
        <summary className="cursor-pointer text-xs">{t('visuals.player.as_text')}</summary>
        <ol className="mt-2 max-h-72 list-decimal space-y-1 overflow-auto pl-6">
          {stills.map((i, n) => {
            const line = text(frames[i]);
            return (
              <li key={i} aria-current={n === step ? 'step' : undefined} className={cn(n === step && 'font-medium text-nexora-text-main')}>
                {line.say}{line.facts.length > 0 && <span className="text-xs"> ({line.facts.map((f) => `${f.name}: ${f.value}`).join(' · ')})</span>}
              </li>
            );
          })}
        </ol>
      </details>
    </section>
  );
}
