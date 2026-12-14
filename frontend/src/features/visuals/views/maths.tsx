/** Pictures for maths and data: tangent, area, matrix, downhill steps, the normal curve and sampling. */
import { Fragment, useMemo } from 'react';
import { useTranslation } from 'react-i18next';
import type { AreaState, TangentState } from '../engine/calculus';
import { CELLS, type DescentState } from '../engine/descent';
import { short } from '../engine/frames';
import { times, type M2, type MatrixState, type V2 } from '../engine/linear';
import { normal, type BellState, type SampleState } from '../engine/stats';
import type { ViewProps } from './algorithms';
import { Chart, COLORS, INK, Legend, linePath, reach, room, type Place } from './Chart';

const HOT = COLORS[1];
const numbers = (points: [number, number | null][]) => points.flatMap((p) => (p[1] === null ? [] : [p[1]]));
/** The middle of the values decides the height, so one steep end does not flatten the rest. */
const fit = (ys: number[]): [number, number] => {
  const s = [...ys].sort((a, b) => a - b);
  const [lo, hi] = [s[0], s[s.length - 1]];
  const [q1, q3] = [s[Math.floor(s.length * 0.1)], s[Math.floor(s.length * 0.9)]];
  const wide = (q3 - q1 || 1) * 2;
  return room(Math.max(lo, q1 - wide), Math.min(hi, q3 + wide), 0.1);
};

export function TangentView({ state, label }: ViewProps<TangentState>) {
  const { t } = useTranslation();
  const { curve, x, y, slope, gap, trace, range } = state;
  const ys = useMemo(() => fit(numbers(curve)), [curve]);
  const line = (v: number) => y + slope * (v - x);
  const slopes: [number, number] = trace.length > 1 ? fit([0, ...numbers(trace)]) : [-1, 1];
  const ends: [number, number][] = [[range[0], line(range[0])], [range[1], line(range[1])]];
  return (
    <div className="space-y-2">
      <Chart clip x={range} y={ys} xLabel="x" yLabel="f(x)" label={label} height={280}>
        {(p) => (
          <g>
            <path d={linePath(curve, p, ys)} fill="none" stroke={COLORS[0]} strokeWidth={2.5} />
            <line x1={p.px(ends[0][0])} y1={p.py(ends[0][1])} x2={p.px(ends[1][0])} y2={p.py(ends[1][1])} stroke={HOT} strokeWidth={2.5} strokeDasharray={gap === null ? undefined : '7 4'} />
            {gap !== null && <circle cx={p.px(x + gap)} cy={p.py(line(x + gap))} r={5} fill={INK.white} stroke={HOT} strokeWidth={2.5} />}
            <circle cx={p.px(x)} cy={p.py(y)} r={6} fill={HOT} stroke={INK.white} strokeWidth={2} />
          </g>
        )}
      </Chart>
      {trace.length > 1 && (
        <Chart clip x={range} y={slopes} xLabel="x" yLabel="f'(x)" label={t('visuals.pic.slope_graph')} height={180}>
          {(p) => (
            <g>
              <path d={linePath(trace, p, slopes)} fill="none" stroke={HOT} strokeWidth={2.5} />
              <circle cx={p.px(x)} cy={p.py(slope)} r={5} fill={HOT} stroke={INK.white} strokeWidth={2} />
            </g>
          )}
        </Chart>
      )}
      <Legend items={[{ label: t('visuals.pic.curve'), color: COLORS[0] }, { label: t(gap === null ? 'visuals.pic.tangent' : 'visuals.pic.secant'), color: HOT, dashed: gap !== null }]} />
    </div>
  );
}

export function AreaView({ state, label }: ViewProps<AreaState>) {
  const { curve, bars, range } = state;
  const ys = room(Math.min(0, ...numbers(curve)), Math.max(0, ...numbers(curve)), 0.08);
  return (
    <Chart x={room(...range, 0.03)} y={ys} xLabel="x" yLabel="f(x)" label={label} height={300}>
      {(p) => (
        <g>
          {bars.map((b, i) => (
            <rect key={i} x={p.px(b.x0)} width={Math.max(0.5, p.px(b.x1) - p.px(b.x0))} y={p.py(Math.max(0, b.h))} height={Math.abs(p.py(b.h) - p.py(0))}
                  fill={b.h < 0 ? '#F3D3C0' : INK.fill} stroke={bars.length > 100 ? 'none' : b.h < 0 ? HOT : INK.primary} strokeWidth={1} />
          ))}
          <path d={linePath(curve, p, ys)} fill="none" stroke={INK.text} strokeWidth={2.5} />
        </g>
      )}
    </Chart>
  );
}

const SPAN = 4;
/** An arrow from the origin. */
function Arrow({ p, to, color, name }: { p: Place; to: V2; color: string; name?: string }) {
  const [x1, y1, x2, y2] = [p.px(0), p.py(0), p.px(to[0]), p.py(to[1])];
  const size = Math.hypot(x2 - x1, y2 - y1);
  if (size < 1) return <circle cx={x1} cy={y1} r={5} fill={color} />;
  const [ux, uy] = [(x2 - x1) / size, (y2 - y1) / size];
  const head = Math.min(13, size);
  return (
    <g>
      <line x1={x1} y1={y1} x2={x2 - ux * head * 0.7} y2={y2 - uy * head * 0.7} stroke={color} strokeWidth={4} />
      <path d={`M${x2} ${y2}L${x2 - ux * head - uy * 6} ${y2 - uy * head + ux * 6}L${x2 - ux * head + uy * 6} ${y2 - uy * head - ux * 6}z`} fill={color} />
      {name && <text x={x2 + ux * 13} y={y2 + uy * 13 + 5} textAnchor="middle" fontSize={15} fontWeight={700} fontStyle="italic" fill={color} stroke={INK.white} strokeWidth={4} paintOrder="stroke">{name}</text>}
    </g>
  );
}

export function MatrixView({ state, label }: ViewProps<MatrixState>) {
  const { m, target, show, eigen, point } = state;
  const at = (p: Place, v: V2) => { const [a, b] = times(m, v); return `${p.px(a).toFixed(1)} ${p.py(b).toFixed(1)}`; };
  const lines = Array.from({ length: 13 }, (_, i) => i - 6);
  const cell = (v: number) => short(v);
  return (
    <div className="flex flex-col items-center gap-3 sm:flex-row sm:justify-center">
      <div className="w-full max-w-md overflow-hidden">
        <Chart quiet square x={[-SPAN, SPAN]} y={[-SPAN, SPAN]} label={label} height={380} width={380}>
          {(p) => (
            <g>
              {lines.map((k) => (
                <Fragment key={k}>
                  <line x1={p.px(k)} x2={p.px(k)} y1={p.py(-SPAN)} y2={p.py(SPAN)} stroke={INK.line} strokeWidth={1} />
                  <line y1={p.py(k)} y2={p.py(k)} x1={p.px(-SPAN)} x2={p.px(SPAN)} stroke={INK.line} strokeWidth={1} />
                  <path d={`M${at(p, [k, -6])}L${at(p, [k, 6])}M${at(p, [-6, k])}L${at(p, [6, k])}`} stroke="#7FA6D3" strokeWidth={k === 0 ? 2 : 1} fill="none" />
                </Fragment>
              ))}
              <path d={`M${at(p, [0, 0])}L${at(p, [1, 0])}L${at(p, [1, 1])}L${at(p, [0, 1])}z`} fill={COLORS[0]} fillOpacity={show.includes('area') ? 0.4 : 0.18} stroke={COLORS[0]} />
              {show.includes('eigen') && eigen.map((e) => {
                const far: V2 = [e.v[0] * 6, e.v[1] * 6];
                return (
                  <g key={e.value}>
                    <line x1={p.px(-far[0])} y1={p.py(-far[1])} x2={p.px(far[0])} y2={p.py(far[1])} stroke={COLORS[3]} strokeWidth={2} strokeDasharray="6 4" />
                    <Arrow p={p} to={[e.v[0] * e.value, e.v[1] * e.value]} color={COLORS[3]} name={`×${short(e.value)}`} />
                  </g>
                );
              })}
              {show.includes('i') && <Arrow p={p} to={times(m, [1, 0])} color={COLORS[1]} name="i" />}
              {show.includes('j') && <Arrow p={p} to={times(m, [0, 1])} color={COLORS[2]} name="j" />}
              {show.includes('point') && (
                <g>
                  <circle cx={p.px(point[0])} cy={p.py(point[1])} r={5} fill={INK.white} stroke={INK.text} strokeWidth={2} />
                  <circle cx={p.px(times(m, point)[0])} cy={p.py(times(m, point)[1])} r={6} fill={INK.text} stroke={INK.white} strokeWidth={2} />
                </g>
              )}
            </g>
          )}
        </Chart>
      </div>
      <MatrixBox m={target} cell={cell} />
    </div>
  );
}

function MatrixBox({ m, cell }: { m: M2; cell: (v: number) => string }) {
  return (
    <table className="border-x-2 border-nexora-text-main text-center text-lg font-semibold tabular-nums">
      <tbody>{m.map((row, i) => <tr key={i}><td className="px-3 py-1 text-[#C2571A]">{cell(row[0])}</td><td className="px-3 py-1 text-[#0E8A6A]">{cell(row[1])}</td></tr>)}</tbody>
    </table>
  );
}

/** One blue from light (low) to dark (high). */
const shade = (part: number) => {
  const mix = (a: number, b: number) => Math.round(a + (b - a) * Math.min(1, Math.max(0, part)));
  return `rgb(${mix(243, 36)}, ${mix(248, 90)}, ${mix(255, 155)})`;
};

export function DescentView({ state, label }: ViewProps<DescentState>) {
  const { t } = useTranslation();
  const { surface, heights, lo, hi, path, arrow } = state;
  const { span } = surface;
  const size = (2 * span) / CELLS;
  // steps of the root spread the low part, where the valley is, over more shades
  const map = useMemo(() => heights.map((row) => row.map((v) => shade(Math.sqrt((v - lo) / (hi - lo || 1))))), [heights, lo, hi]);
  const inside = (v: number) => Math.max(-span, Math.min(span, v));
  return (
    <div className="space-y-2">
      <Chart square x={[-span, span]} y={[-span, span]} xLabel="x" yLabel="y" label={label} height={400} width={430}>
        {(p) => (
          <g>
            {map.map((row, r) => row.map((color, c) => (
              <rect key={`${r}-${c}`} x={p.px(-span + c * size)} y={p.py(span - r * size)} width={size * p.unit + 0.6} height={size * p.unit + 0.6} fill={color} />
            )))}
            <polyline points={path.map(([x, y]) => `${p.px(inside(x))},${p.py(inside(y))}`).join(' ')} fill="none" stroke={INK.white} strokeWidth={5} />
            <polyline points={path.map(([x, y]) => `${p.px(inside(x))},${p.py(inside(y))}`).join(' ')} fill="none" stroke={HOT} strokeWidth={2.5} />
            {path.map(([x, y], i) => <circle key={i} cx={p.px(inside(x))} cy={p.py(inside(y))} r={i === path.length - 1 ? 7 : 3.5} fill={i === path.length - 1 ? HOT : INK.white} stroke={i === path.length - 1 ? INK.white : HOT} strokeWidth={2} />)}
            {arrow && (() => {
              const [x, y] = path[path.length - 1];
              const size2 = Math.hypot(...arrow) || 1;
              const [dx, dy] = [(arrow[0] / size2) * 0.9, (arrow[1] / size2) * 0.9];
              return <line x1={p.px(x)} y1={p.py(y)} x2={p.px(inside(x + dx))} y2={p.py(inside(y + dy))} stroke={INK.text} strokeWidth={3} strokeDasharray="5 3" />;
            })()}
          </g>
        )}
      </Chart>
      <div className="flex items-center justify-center gap-2 text-xs text-nexora-text-secondary">
        <span>{t('visuals.pic.low')} {short(lo, 1)}</span>
        <span aria-hidden className="h-3 w-32 rounded" style={{ background: `linear-gradient(to right, ${shade(0)}, ${shade(1)})` }} />
        <span>{t('visuals.pic.high')} {short(hi, 1)}</span>
      </div>
    </div>
  );
}

const curveOf = (m: number, s: number, lo: number, hi: number, scale = 1): [number, number][] =>
  Array.from({ length: 121 }, (_, i) => { const x = lo + ((hi - lo) * i) / 120; return [x, normal(x, m, s) * scale]; });

export function BellView({ state, label }: ViewProps<BellState>) {
  const { t } = useTranslation();
  const { m, s, shade: k, ghost } = state;
  const y: [number, number] = [0, 0.72];
  return (
    <div className="space-y-2">
      <Chart x={[-5, 5]} y={y} xLabel={k || (!ghost && s === 1) ? 'z' : 'x'} label={label} height={280}>
        {(p) => (
          <g>
            {k !== null && <path d={`M${p.px(-k)} ${p.py(0)}${curveOf(0, 1, -k, k).map(([a, b]) => `L${p.px(a)} ${p.py(b)}`).join('')}L${p.px(k)} ${p.py(0)}z`} fill={INK.fill} stroke={INK.primary} />}
            {ghost && <path d={linePath(curveOf(0, 1, -5, 5), p, y)} fill="none" stroke={INK.axis} strokeWidth={2} strokeDasharray="5 4" />}
            <path d={linePath(curveOf(m, s, -5, 5), p, y)} fill="none" stroke={INK.primary} strokeWidth={3} />
            <line x1={p.px(m)} x2={p.px(m)} y1={p.py(0)} y2={p.py(normal(m, m, s))} stroke={HOT} strokeWidth={2} strokeDasharray="4 3" />
          </g>
        )}
      </Chart>
      {ghost && <Legend items={[{ label: t('visuals.pic.before'), color: INK.axis, dashed: true }, { label: t('visuals.pic.after'), color: INK.primary }]} />}
    </div>
  );
}

export function SampleView({ state, label }: ViewProps<SampleState>) {
  const { t } = useTranslation();
  const { hist, marks, m, s, n, curve, of } = state;
  const [lo, hi] = [hist[0].x0, hist[hist.length - 1].x1];
  const scale = n * (hist[0].x1 - hist[0].x0);
  const top = Math.max(...hist.map((b) => b.count), curve ? normal(m, m, s) * scale : 0) * 1.12;
  return (
    <div className="space-y-2">
      <Chart x={reach([lo, hi])} y={[0, top]} xLabel={t(of === 'means' ? 'visuals.pic.sample_mean' : 'visuals.pic.value')} yLabel={t('visuals.pic.how_many')} label={label} height={300}>
        {(p) => (
          <g>
            {hist.map((b, i) => b.count > 0 && <rect key={i} x={p.px(b.x0) + 0.5} width={Math.max(1, p.px(b.x1) - p.px(b.x0) - 1)} y={p.py(b.count)} height={p.py(0) - p.py(b.count)} fill={of === 'means' ? COLORS[2] : '#9CBFE4'} />)}
            {curve && <path d={linePath(curveOf(m, s, lo, hi, scale), p, [0, top])} fill="none" stroke={INK.text} strokeWidth={2.5} />}
            <line x1={p.px(m)} x2={p.px(m)} y1={p.py(0)} y2={p.py(top)} stroke={HOT} strokeWidth={2} strokeDasharray="5 4" />
            {marks.map((v, i) => <path key={i} d={`M${p.px(v)} ${p.py(0)}l-5 -11h10z`} fill={HOT} stroke={INK.white} />)}
          </g>
        )}
      </Chart>
      <Legend items={[{ label: t('visuals.pic.mean_all'), color: HOT, dashed: true }, ...(curve ? [{ label: t('visuals.pic.normal'), color: INK.text }] : [])]} />
    </div>
  );
}
