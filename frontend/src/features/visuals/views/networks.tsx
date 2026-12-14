/** Pictures of networks: neurons and weights layer by layer, and the stages of a convolutional network. */
import { useEffect, useRef } from 'react';
import { useTranslation } from 'react-i18next';
import { cn } from '../../../lib/cn';
import type { CnnState, Maps } from '../engine/cnn';
import { short } from '../engine/frames';
import type { NetState } from '../engine/nn';
import type { ViewProps } from './algorithms';
import { Chart, COLORS, Dot, INK, Legend, linePath, reach } from './Chart';

const HOT = COLORS[1];

/** Blue above zero, orange below, white at zero. */
export function signColor(v: number, top: number): [number, number, number] {
  const part = Math.min(1, Math.abs(v) / (top || 1));
  const to = v >= 0 ? [36, 90, 155] : [178, 74, 18];
  return [255, 255, 255].map((c, i) => Math.round(c + (to[i] - c) * part)) as [number, number, number];
}

export function NetView({ state, label }: ViewProps<NetState>) {
  const { t } = useTranslation();
  const { kind, net, pass, shown, focus, inputs, outputs, back, curve } = state;
  const col = (f: string) => (/^Iris /.test(f) ? f : t(`visuals.col.${f}`).replace(/ \(cm\)$/, '')); // the values here are scaled
  if (kind === 'curve') {
    const y: [number, number] = [0, Math.max(...curve.map((c) => Math.max(c.train, c.valid))) * 1.05];
    return (
      <div className="space-y-2">
        <Chart x={[0, curve.length - 1]} y={y} xLabel={t('visuals.pic.round')} yLabel={t('visuals.pic.error')} label={label} height={260}>
          {(p) => (
            <g>
              <path d={linePath(curve.map((c) => [c.epoch, c.train]), p, y)} fill="none" stroke={COLORS[0]} strokeWidth={2.5} />
              <path d={linePath(curve.map((c) => [c.epoch, c.valid]), p, y)} fill="none" stroke={HOT} strokeWidth={2.5} strokeDasharray="6 4" />
            </g>
          )}
        </Chart>
        <Legend items={[{ label: t('visuals.pic.learned_from'), color: COLORS[0] }, { label: t('visuals.pic.never_seen'), color: HOT, dashed: true }]} />
      </div>
    );
  }
  if (kind === 'map' && state.codes) {
    const { points, target, classes, here } = state.codes;
    return (
      <div className="space-y-2">
        <Chart square x={reach(points.map((p) => p[0]))} y={reach(points.map((p) => p[1]))} xLabel={t('visuals.pic.code_n', { n: 1 })} yLabel={t('visuals.pic.code_n', { n: 2 })} label={label} height={360} width={420}>
          {({ px, py }) => (
            <g>
              {points.map((p, i) => <Dot key={i} x={px(p[0])} y={py(p[1])} kind={target[i]} />)}
              <circle cx={px(here[0])} cy={py(here[1])} r={10} fill="none" stroke={INK.text} strokeWidth={3} />
            </g>
          )}
        </Chart>
        <Legend items={classes.map((c, k) => ({ label: c, kind: k }))} />
      </div>
    );
  }
  if (kind === 'compare' && state.pairs) {
    const top = Math.max(...state.pairs.flatMap((p) => [p.was, p.now]));
    return (
      <ul className="mx-auto max-w-lg space-y-3" aria-label={label}>
        {state.pairs.map((p) => (
          <li key={p.feature} className="text-xs text-nexora-text-secondary">
            <p className="mb-1 font-medium text-nexora-text-main">{col(p.feature)}</p>
            {([['was', p.was, INK.primary], ['now', p.now, HOT]] as const).map(([k, v, color]) => (
              <div key={k} className="flex items-center gap-2">
                <span className="w-20 shrink-0">{t(`visuals.f.${k}`)}</span>
                <span aria-hidden className="h-3 flex-1"><span className="block h-3 rounded" style={{ width: `${(Math.max(0, v) / top) * 100}%`, backgroundColor: color }} /></span>
                <span className="w-14 shrink-0 tabular-nums text-nexora-text-main">{short(v, 1)} cm</span>
              </div>
            ))}
          </li>
        ))}
      </ul>
    );
  }
  const [w, h] = [620, 300];
  const x = (layer: number) => 150 + layer * 165;
  const y = (layer: number, i: number) => (h / (pass.a[layer].length + 1)) * (i + 1);
  const most = Math.max(...net.layers.flatMap((l) => l.w.flat().map(Math.abs)));
  const top = Math.max(...pass.a.flat().map(Math.abs));
  return (
    <div className="space-y-2">
      <div className="overflow-x-auto">
        <svg viewBox={`0 0 ${w} ${h}`} role="img" aria-label={label} className="mx-auto block h-auto w-full" style={{ maxWidth: 720, minWidth: 460 }}>
          {net.layers.map((l, k) => l.w.map((row, i) => row.map((v, j) => {
            const lit = focus !== null && focus[0] === k + 1 && focus[1] === i;
            const known = i < shown[k + 1] || lit;
            return (
              <line key={`${k}-${i}-${j}`} x1={x(k) + 17} y1={y(k, j)} x2={x(k + 1) - 17} y2={y(k + 1, i)} stroke={v < 0 ? HOT : INK.primary} strokeDasharray={v < 0 ? '5 3' : undefined}
                    strokeWidth={0.6 + (Math.abs(v) / most) * 4} strokeOpacity={lit ? 1 : known ? (focus ? 0.12 : 0.45) : 0.12} />
            );
          })))}
          {pass.a.map((layer, k) => layer.map((v, i) => {
            const known = i < shown[k];
            const lit = focus !== null && focus[0] === k && focus[1] === i;
            const [r, g, b] = signColor(known ? v : 0, top);
            const dark = known && Math.abs(v) / top > 0.5;
            return (
              <g key={`${k}-${i}`} data-known={known || undefined}>
                <circle cx={x(k)} cy={y(k, i)} r={17} fill={`rgb(${r}, ${g}, ${b})`} stroke={lit ? INK.text : '#9DB3C9'} strokeWidth={lit ? 3 : 1.5} />
                <text x={x(k)} y={y(k, i) + 4} textAnchor="middle" fontSize={11} fontWeight={600} fill={dark ? INK.white : INK.text}>{known ? short(v) : ''}</text>
                {k === 0 && <text x={x(k) - 24} y={y(k, i) + 4} textAnchor="end" fontSize={11} fill={INK.text}>{col(inputs[i])}</text>}
                {k === pass.a.length - 1 && <text x={x(k) + 24} y={y(k, i) + 4} fontSize={11} fill={INK.text}>{col(outputs[i])}</text>}
              </g>
            );
          }))}
          {back && <path d={`M${x(2) - 10} 12H${x(0) + 10}m12 -7l-12 7l12 7`} fill="none" stroke={HOT} strokeWidth={3} />}
        </svg>
      </div>
      <Legend items={[{ label: t('visuals.pic.weight_up'), color: INK.primary }, { label: t('visuals.pic.weight_down'), color: HOT, dashed: true }]} />
    </div>
  );
}

/** One map drawn dot by dot. `ink`: a plain picture, dark on white; otherwise blue above zero and orange below. */
export function MapCanvas({ maps, at, ink, label, className }: { maps: Maps; at: number; ink?: boolean; label?: string; className?: string }) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const ctx = ref.current?.getContext?.('2d');
    if (!ctx) return;
    const { h, w } = maps;
    const v = maps.v.subarray(at * h * w, (at + 1) * h * w);
    let [lo, hi] = [Infinity, -Infinity];
    v.forEach((n) => { lo = Math.min(lo, n); hi = Math.max(hi, n); });
    const top = Math.max(Math.abs(lo), Math.abs(hi));
    const img = ctx.createImageData(w, h);
    v.forEach((n, i) => {
      const grey = 255 - Math.round(((n - lo) / (hi - lo || 1)) * 235);
      const [r, g, b] = ink ? [grey, grey, grey] : signColor(n, top);
      img.data.set([r, g, b, 255], i * 4);
    });
    ctx.putImageData(img, 0, 0);
  }, [maps, at, ink]);
  return <canvas ref={ref} width={maps.w} height={maps.h} role={label ? 'img' : undefined} aria-label={label} aria-hidden={label ? undefined : true}
                 className={cn('border border-nexora-border bg-white [image-rendering:pixelated]', className)} style={{ aspectRatio: `${maps.w} / ${maps.h}` }} />;
}

const PIPE = ['input', 'conv', 'relu', 'pool', 'flatten', 'dense', 'answer'] as const;

export function CnnView({ state, label }: ViewProps<CnnState>) {
  const { t } = useTranslation();
  const { model, stages, probs, at, layer, map, window: close, digit } = state;
  const stage = stages[at];
  const picture = stages[0];
  const used = PIPE.filter((p) => p === 'input' || p === 'answer' || model.layers.some((l) => l.type === p));
  return (
    <div className="space-y-4" aria-label={label} role="group">
      <ol className="flex flex-wrap items-center justify-center gap-1 text-xs">
        {used.map((p) => (
          <li key={p} aria-current={p === layer ? 'step' : undefined} className={cn('rounded-full border px-2 py-0.5', p === layer ? 'border-nexora-primary bg-nexora-primary text-white' : 'border-nexora-border bg-white text-nexora-text-secondary')}>
            {t(`visuals.layer.${p}`)}
          </li>
        ))}
      </ol>
      <div className="flex flex-wrap items-start justify-center gap-5">
        <figure className="w-32 space-y-1 text-center">
          <div className="relative">
            <MapCanvas maps={picture} at={0} ink label={t('visuals.pic.digit', { d: model.classes[digit.label] })} className="w-full" />
            {close && <span aria-hidden className="absolute border-2 border-[#C2571A]" style={{ left: `${(close.c / picture.w) * 100}%`, top: `${(close.r / picture.h) * 100}%`, width: `${(close.size / picture.w) * 100}%`, height: `${(close.size / picture.h) * 100}%` }} />}
          </div>
          <figcaption className="text-xs text-nexora-text-secondary">{t('visuals.layer.input')}</figcaption>
        </figure>
        {close ? <CloseUp values={close.values} kernel={close.kernel} size={close.size} result={close.result} /> : layer === 'input' ? null
          : layer === 'conv' || layer === 'relu' || layer === 'pool' ? (
            <ul className="grid max-w-md flex-1 grid-cols-4 gap-2" aria-label={t('visuals.pic.maps_n', { count: stage.c })}>
              {Array.from({ length: stage.c }, (_, k) => (
                <li key={k} className={cn('rounded p-0.5', layer === 'conv' && k === map && 'ring-2 ring-[#C2571A]')}><MapCanvas maps={stage} at={k} className="w-full" /></li>
              ))}
            </ul>
          ) : layer === 'flatten' ? (
            <div className="max-w-md flex-1"><MapCanvas maps={strip(stage)} at={0} className="w-full" /></div>
          ) : (
            <ul className="min-w-[14rem] max-w-sm flex-1 space-y-1">
              {probs.map((p, k) => {
                const score = stage.v[k];
                const best = Math.max(...Array.from(stage.v, Math.abs));
                const value = layer === 'answer' ? p : Math.abs(score) / best;
                const top = p === Math.max(...probs);
                return (
                  <li key={k} className="flex items-center gap-2 text-xs">
                    <span className={cn('w-4 text-right font-semibold text-nexora-text-main', top && layer === 'answer' && 'text-nexora-primary')}>{model.classes[k]}</span>
                    <span aria-hidden className="h-4 flex-1 rounded bg-nexora-surface-secondary"><span className="block h-4 rounded" style={{ width: `${value * 100}%`, backgroundColor: layer === 'dense' && score < 0 ? HOT : INK.primary }} /></span>
                    <span className="w-14 text-right tabular-nums text-nexora-text-main">{layer === 'answer' ? `${short(p * 100, 1)}%` : short(score, 1)}</span>
                  </li>
                );
              })}
            </ul>
          )}
      </div>
      {(layer === 'conv' || layer === 'relu' || layer === 'pool') && !close && <p className="text-center text-xs text-nexora-text-secondary">{t('visuals.pic.map_colors')}</p>}
    </div>
  );
}

/** The long list folded into rows of 40, only so that it fits on the screen. */
function strip(m: Maps): Maps {
  const w = Math.min(40, m.w);
  const h = Math.ceil(m.w / w);
  const v = new Float64Array(w * h);
  v.set(m.v);
  return { c: 1, h, w, v };
}

function CloseUp({ values, kernel, size, result }: { values: number[]; kernel: number[]; size: number; result: number }) {
  const { t } = useTranslation();
  const grid = (list: number[], name: string, color: boolean) => (
    <figure className="space-y-1 text-center">
      <table className="border-separate border-spacing-0.5 text-center text-[11px] tabular-nums" aria-label={name}>
        <tbody>{Array.from({ length: size }, (_, r) => (
          <tr key={r}>{list.slice(r * size, (r + 1) * size).map((v, c) => {
            const [red, g, b] = signColor(v, Math.max(...list.map(Math.abs)));
            const dark = Math.abs(v) / Math.max(...list.map(Math.abs)) > 0.55;
            return <td key={c} className="h-9 w-11 rounded border border-nexora-border" style={color ? { backgroundColor: `rgb(${red}, ${g}, ${b})`, color: dark ? '#fff' : INK.text } : undefined}>{short(v)}</td>;
          })}</tr>
        ))}</tbody>
      </table>
      <figcaption className="text-xs text-nexora-text-secondary">{name}</figcaption>
    </figure>
  );
  return (
    <div className="flex flex-wrap items-center justify-center gap-3">
      {grid(values, t('visuals.pic.patch'), false)}
      <span aria-hidden className="text-lg text-nexora-text-main">×</span>
      {grid(kernel, t('visuals.pic.filter'), true)}
      <span aria-hidden className="text-lg text-nexora-text-main">=</span>
      <span className="rounded-lg border-2 border-nexora-primary bg-nexora-surface-highlight px-3 py-2 text-lg font-semibold tabular-nums text-nexora-text-main">{short(result)}</span>
    </div>
  );
}
