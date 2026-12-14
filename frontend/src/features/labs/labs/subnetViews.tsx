/** What the subnetting lab draws: the addresses of one network, the place of several networks, the run and the named mistake. */
import { useEffect, useId, useMemo, useState, type ReactNode } from 'react';
import { CheckCircle2, ChevronsRight, CircleAlert, Lightbulb, Minus, RotateCcw, XCircle } from 'lucide-react';
import { Alert, Button } from '../../../components/ui/primitives';
import { cn } from '../../../lib/cn';
import { isNetworkAddress, maskOf, networkOf, shared, showAddress, showNetwork, smallestPrefix, total, usable, type Net } from '../engine/subnet';
import { addressOf, blockOf, FIELDS, netOf, type SubnetAnswer, type SubnetTask } from '../engine/subnetTasks';
import { judgeSubnet, noteText, runSubnet, SUBNET_RULES } from '../mistakes/subnet';
import type { Line, Named } from '../mistakes/types';
import { useWords } from '../ui/words';

/** Brings something that has just appeared into view, moving the page as little as possible (a ref callback). */
export const intoView = (el: HTMLElement | null) => el?.scrollIntoView({ block: 'nearest', behavior: still() ? 'auto' : 'smooth' });

export const still = () => typeof window.matchMedia === 'function' && window.matchMedia('(prefers-reduced-motion: reduce)').matches;

/** An answer in one short line, the same in every language. */
export function answerText(task: SubnetTask, a: SubnetAnswer): string {
  if (task.kind === 'size') return `/${a.prefix}`;
  if (task.kind === 'range') return FIELDS.map((f) => a[f]).join(', ');
  return task.kind === 'split' ? a.networks!.join(', ') : a.pair!.map((i) => task.networks[i]).join(' + ');
}

// ---------------------------------------------------------------- one network, address by address
const MOST_CELLS = 256;
type Cell = 'network' | 'computer' | 'free' | 'broadcast' | 'failed';
const LOOK: Record<Cell, string> = {
  network: 'bg-slate-500', computer: 'bg-nexora-primary', free: 'border border-nexora-border bg-white', broadcast: 'bg-amber-500', failed: 'bg-nexora-danger',
};

/** Every square is an address (or a few, in a large network). `given` computers have theirs; the first and the last
 *  square are never for computers. `tried` is true once a computer asked for the last one. */
export function AddressGrid({ net, given, tried }: { net: Net; given: number; tried: boolean }) {
  const { t } = useWords();
  const all = total(net.prefix);
  const cells = Math.min(MOST_CELLS, all);
  const each = all / cells;
  const kinds = useMemo(() => Array.from({ length: cells }, (_, i): Cell => {
    if (i === cells - 1) return tried ? 'failed' : 'broadcast';
    if (i === 0) return 'network';
    return i * each <= given ? 'computer' : 'free';
  }), [cells, each, given, tried]);
  const label = t('labs.subnet.grid_alt', { net: showNetwork(net), given, usable: usable(net.prefix) });
  return (
    <div className="space-y-2">
      <div role="img" aria-label={tried ? `${label} ${t('labs.subnet.grid_fail', { n: given + 1 })}` : label} className="grid gap-[2px] sm:gap-[3px]"
           style={{ gridTemplateColumns: `repeat(${cells <= 64 ? 16 : 32}, minmax(0, 1fr))`, maxWidth: cells <= 64 ? '22rem' : '44rem' }}>
        {kinds.map((k, i) => <span key={i} data-cell={k} className={cn('aspect-square rounded-[2px]', LOOK[k], k === 'failed' && 'ring-2 ring-nexora-danger ring-offset-1')} />)}
      </div>
      <ul aria-hidden className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-nexora-text-secondary">
        {(['network', 'computer', 'free', tried ? 'failed' : 'broadcast'] as const).map((k) => <li key={k} className="inline-flex items-center gap-1.5"><span className={cn('h-2.5 w-2.5 rounded-[2px]', LOOK[k])} />{t(`labs.subnet.c_${k}`)}</li>)}
      </ul>
      {each > 1 && <p className="text-xs text-nexora-text-secondary">{t('labs.subnet.each', { n: each.toLocaleString('en-US') })}</p>}
    </div>
  );
}

// ---------------------------------------------------------------- where several networks lie
/** One row for each network, drawn to scale in the block. Addresses that two networks share are red. A network that
 *  does not start at a network address is drawn where the student put it, in amber. */
export function BlockMap({ rows, within }: { rows: { label: string; net: Net }[]; within: Net }) {
  const { t } = useWords();
  const [lo, size] = [networkOf(within.address, within.prefix), total(within.prefix)];
  const place = (from: number, to: number) => {
    const [a, b] = [Math.max(0, (from - lo) / size), Math.min(1, (to + 1 - lo) / size)];
    return a < b ? { left: `${a * 100}%`, width: `${(b - a) * 100}%` } : null;
  };
  const ends = { from: showAddress(lo), to: showAddress(lo + size - 1) };
  const end = (n: Net) => Math.min(0xffffffff, n.address + total(n.prefix) - 1);
  const good = rows.map(({ net }) => isNetworkAddress(net.address, net.prefix));
  return (
    <div role="img" aria-label={t('labs.subnet.map_alt', { ...ends, list: rows.map((r) => `${showNetwork(r.net)}: ${showAddress(r.net.address)} - ${showAddress(end(r.net))}`).join('; ') })} className="space-y-1.5">
      <div className="flex justify-between gap-2 font-mono text-[11px] text-nexora-text-secondary"><span>{ends.from}</span><span>{ends.to}</span></div>
      {rows.map((r, i) => {
        const bar = place(r.net.address, end(r.net));
        return (
          <div key={i}>
            <p className="flex flex-wrap justify-between gap-x-3 text-xs"><span>{r.label}</span><span className="font-mono">{showNetwork(r.net)}</span></p>
            <div className="relative h-5 overflow-hidden rounded border border-nexora-border bg-nexora-surface-subtle">
              {bar && <span className={cn('absolute inset-y-0 min-w-[3px] rounded-sm', good[i] ? 'bg-nexora-primary' : 'bg-amber-500')} style={bar} />}
              {rows.map((o, j) => {
                const both = i === j || !good[i] || !good[j] ? null : shared(r.net, o.net);
                const red = both && place(both.from, both.to);
                return red ? <span key={j} data-shared className="absolute inset-y-0 min-w-[3px] bg-nexora-danger" style={red} /> : null;
              })}
            </div>
          </div>
        );
      })}
    </div>
  );
}

// ---------------------------------------------------------------- the run
/** `upTo`: only the first lines are shown yet. The others keep their place, so the page does not jump while it runs. */
export function Lines({ lines, label, upTo = lines.length }: { lines: Line[]; label: string; upTo?: number }) {
  const { t } = useWords();
  return (
    <ol aria-label={label} className="space-y-1.5">
      {lines.map((l, i) => {
        const Icon = l.ok === null ? Minus : l.ok ? CheckCircle2 : XCircle;
        return (
          <li key={i} data-ok={String(l.ok)} style={i < upTo ? undefined : { visibility: 'hidden' }} className={cn('flex gap-2 rounded-lg border px-3 py-2 text-sm', l.ok === false ? 'border-red-200 bg-nexora-danger-bg font-medium text-nexora-danger' : 'border-nexora-border bg-white')}>
            <Icon aria-hidden className={cn('mt-0.5 h-4 w-4 shrink-0', l.ok === null ? 'text-nexora-text-secondary' : l.ok ? 'text-nexora-success' : 'text-nexora-danger')} />
            <span className="min-w-0 break-words">{t(`labs.run.${l.say}`, l.vars)}</span>
          </li>
        );
      })}
    </ol>
  );
}

/** One moment of the run: how many lines are shown, and how many computers of a size question have asked so far. */
interface Beat { lines: number; asked: number; wait: number }
function beatsOf(task: SubnetTask, lines: Line[]): Beat[] {
  const out: Beat[] = [];
  let asked = 0;
  lines.forEach((l, i) => {
    if (task.kind === 'size' && l.say === 'some') { // the boring computers go fast
      const end = Number(l.vars.b);
      const steps = Math.min(16, end);
      for (let s = 1; s < steps; s += 1) out.push({ lines: i, asked: Math.round((end * s) / steps), wait: 70 });
      asked = end;
    } else if (l.say === 'one' || l.say === 'broadcast') asked = Number(l.vars.n);
    out.push({ lines: i + 1, asked, wait: l.ok === false ? 700 : 450 });
  });
  return out;
}

/** Runs the student's own answer. Nothing is decided here: the lines come from the engine. */
export function RunView({ task, answer, onDone }: { task: SubnetTask; answer: SubnetAnswer; onDone: () => void }) {
  const { t } = useWords();
  const lines = useMemo(() => runSubnet(task, answer), [task, answer]);
  const beats = useMemo(() => beatsOf(task, lines), [task, lines]);
  const last = beats.length - 1;
  const [at, setAt] = useState(() => (still() ? last : 0));
  const done = at >= last;
  useEffect(() => {
    if (done) { onDone(); return undefined; }
    const timer = window.setTimeout(() => setAt(at + 1), beats[at + 1].wait);
    return () => window.clearTimeout(timer);
  }, [at, done]); // eslint-disable-line react-hooks/exhaustive-deps
  const beat = beats[at];
  let picture: ReactNode = null;
  if (task.kind === 'size') {
    const net = { address: networkOf(addressOf(task.network), answer.prefix!), prefix: answer.prefix! };
    picture = <AddressGrid net={net} given={Math.min(beat.asked, usable(net.prefix))} tried={beat.asked > usable(net.prefix)} />;
  } else if (task.kind === 'split') {
    picture = <BlockMap within={blockOf(task)} rows={task.hosts.map((n, i) => ({ label: t('labs.subnet.group', { n }), net: netOf(answer.networks![i]) }))} />;
  } else if (task.kind === 'find_overlap') {
    picture = <BlockMap within={{ address: netOf(task.networks[0]).address, prefix: 24 }} rows={answer.pair!.map((i) => ({ label: '', net: netOf(task.networks[i]) }))} />;
  }
  const fails = lines.filter((l) => l.ok === false);
  return (
    <div className="space-y-3">
      {picture}
      <Lines lines={lines} upTo={beat.lines} label={t('labs.subnet.run_lines')} />
      <div className="flex flex-wrap items-center gap-2">
        {done ? <Button size="sm" variant="secondary" icon={<RotateCcw className="h-4 w-4" aria-hidden />} onClick={() => setAt(still() ? last : 0)}>{t('labs.subnet.again')}</Button>
          : <Button size="sm" variant="secondary" icon={<ChevronsRight className="h-4 w-4" aria-hidden />} onClick={() => setAt(last)}>{t('labs.subnet.skip')}</Button>}
        {/* for a screen reader: that it runs, then how it ended, not every line as it appears */}
        <p role="status" className={done ? 'sr-only' : 'text-xs text-nexora-text-secondary'}>
          {done ? (fails.length ? fails : lines.slice(-1)).map((l) => t(`labs.run.${l.say}`, l.vars)).join(' ') : t('labs.subnet.running')}
        </p>
      </div>
    </div>
  );
}

// ---------------------------------------------------------------- the name of the mistake
function NamedCard({ text, lead }: { text: Named; lead?: boolean }) {
  const { t } = useWords();
  return (
    <div className={cn('rounded-xl border p-4', lead ? 'border-amber-300 bg-nexora-warning-bg' : 'border-nexora-border bg-white')}>
      <p className={cn('flex items-start gap-2 font-semibold text-nexora-text-main', lead && 'text-lg')}><CircleAlert aria-hidden className="mt-1 h-4 w-4 shrink-0 text-nexora-warning" />{t(`labs.mistake.${text.name}`)}</p>
      <p className="mt-1 break-words text-sm text-nexora-text-main">{t(`labs.mistake.${text.why}`, text.vars)}</p>
      <p className="mt-2 flex items-start gap-2 text-sm text-nexora-text-main"><Lightbulb aria-hidden className="mt-0.5 h-4 w-4 shrink-0 text-nexora-primary" /><span className="min-w-0 break-words"><b>{t('labs.mistake.remember')}:</b> {t(`labs.mistake.${text.tip}`, text.vars)}</span></p>
    </div>
  );
}

/** The rules that fit, the two cases that are told apart, or the honest "cannot name it". */
export function NameIt({ task, answer }: { task: SubnetTask; answer: SubnetAnswer }) {
  const { t } = useWords();
  const v = judgeSubnet(task, answer);
  if (v.correct) return <Alert tone="success">{t('labs.mistake.none')}</Alert>;
  const named = [...SUBNET_RULES.filter((r) => v.mistakes.includes(r.id)).map((r) => r.text(task, answer)), ...(v.note ? [noteText(task, answer, v.note)] : [])];
  if (!named.length) return <NamedCard lead text={{ name: 'unknown.name', why: 'unknown.why', tip: 'unknown.tip', vars: {} }} />;
  return (
    <div className="space-y-2">
      <NamedCard lead text={named[0]} />
      {named.length > 1 && <p className="text-xs font-medium text-nexora-text-secondary">{t('labs.mistake.also')}</p>}
      {named.slice(1).map((n) => <NamedCard key={n.name} text={n} />)}
      <p className="text-xs text-nexora-text-secondary">{t('labs.mistake.by_rule')}</p>
    </div>
  );
}

// ---------------------------------------------------------------- fix it with the slider
/** The same question, filled again for every size. It starts at the student's own answer. */
export function FixIt({ network, hosts, start }: { network: string; hosts: number; start: number }) {
  const { t, w } = useWords();
  const id = useId();
  const [prefix, setPrefix] = useState(start);
  const room = usable(prefix);
  const fits = room >= hosts;
  const best = prefix === smallestPrefix(hosts);
  const net = { address: networkOf(addressOf(network), prefix), prefix };
  const state = fits ? t(best ? 'labs.subnet.fix_best' : 'labs.subnet.fix_large') : t('labs.subnet.fix_small', { n: room + 1 });
  const numbers = [[w('computers'), hosts.toLocaleString('en-US')], [t('labs.subnet.usable'), room.toLocaleString('en-US')], [t('labs.subnet.mask'), showAddress(maskOf(prefix))]];
  return (
    <div className="space-y-4">
      <p className="text-sm text-nexora-text-secondary">{t('labs.subnet.fix_hint')}</p>
      <div className="space-y-1">
        <div className="flex items-baseline justify-between gap-2"><label htmlFor={id} className="text-sm font-medium">{t('labs.subnet.size')}</label><span aria-hidden className="text-2xl font-semibold tabular-nums text-nexora-primary">/{prefix}</span></div>
        <input id={id} type="range" min={8} max={30} step={1} value={prefix} aria-valuetext={t('labs.subnet.fix_state', { prefix, usable: room })}
               onChange={(e) => setPrefix(Number(e.target.value))} className="h-8 w-full accent-[#2F6DB5]" />
        <p aria-hidden className="flex justify-between text-xs text-nexora-text-secondary"><span>/8</span><span>/30</span></p>
      </div>
      <dl className="grid grid-cols-2 gap-2 sm:grid-cols-3">
        {numbers.map(([k, v], i) => (
          <div key={k} className={cn('rounded-xl border px-3 py-2', i === 1 ? (fits ? 'border-emerald-200 bg-nexora-success-bg' : 'border-red-200 bg-nexora-danger-bg') : 'border-nexora-border bg-nexora-surface-subtle', i === 2 && 'col-span-2 sm:col-span-1')}>
            <dt className="text-xs text-nexora-text-secondary">{k}</dt><dd className="break-words text-lg font-semibold tabular-nums text-nexora-text-main">{v}</dd>
          </div>
        ))}
      </dl>
      <AddressGrid net={net} given={Math.min(hosts, room)} tried={!fits} />
      <Alert tone={best ? 'success' : 'warning'}>{state}</Alert>
    </div>
  );
}
