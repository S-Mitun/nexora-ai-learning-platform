/** Pictures of real measurements: turning the axes (PCA) and joining groups. */
import { useTranslation } from 'react-i18next';
import type { ClusterState } from '../engine/cluster';
import { short } from '../engine/frames';
import type { PcaState, XY } from '../engine/pca';
import type { ViewProps } from './algorithms';
import { Chart, COLORS, Dot, INK, Legend, reach } from './Chart';

const HOT = COLORS[1];
const isPart = (name: string) => /^PC\d$/.test(name);

export function PcaView({ state, label }: ViewProps<PcaState>) {
  const { t } = useTranslation();
  const name = (f: string) => (isPart(f) ? f : t(`visuals.col.${f}`).replace(state.scaled ? / \(cm\)$/ : /$^/, '')); // scaled values have no unit
  if (state.kind !== 'points') {
    const top = state.kind === 'bars' ? 100 : 1;
    return (
      <ul className="mx-auto max-w-lg space-y-1.5" aria-label={label}>
        {state.bars.map((b) => (
          <li key={b.label} className="flex items-center gap-2 text-sm">
            <span className="w-36 shrink-0 text-right text-xs text-nexora-text-main">{name(b.label)}</span>
            <span aria-hidden className="h-5 flex-1 rounded bg-nexora-surface-secondary"><span className="block h-5 rounded" style={{ width: `${(Math.abs(b.value) / top) * 100}%`, backgroundColor: b.value < 0 ? HOT : INK.primary }} /></span>
            <span className="w-14 shrink-0 text-xs tabular-nums text-nexora-text-main">{state.kind === 'bars' ? `${short(b.value, 1)}%` : short(b.value, 2)}</span>
          </li>
        ))}
      </ul>
    );
  }
  const { points, target, classes, axes, line, drop } = state;
  const turned = line !== null;
  const xs = points.map((p) => p[0]);
  const ys = points.map((p) => p[1]);
  const square = turned || isPart(axes[0]);
  const wide: [number, number] = [-3.2, 3.2];
  const foot = ([x, y]: XY): XY => { const d = x * Math.cos(line!) + y * Math.sin(line!); return [d * Math.cos(line!), d * Math.sin(line!)]; };
  return (
    <div className="space-y-2">
      <Chart square={square} x={turned ? wide : reach(xs)} y={turned ? wide : reach(ys)} xLabel={name(axes[0])} yLabel={name(axes[1])} label={label} height={turned ? 400 : 340} width={turned ? 440 : 560}>
        {({ px, py }) => (
          <g>
            {turned && <line x1={px(-3.1 * Math.cos(line))} y1={py(-3.1 * Math.sin(line))} x2={px(3.1 * Math.cos(line))} y2={py(3.1 * Math.sin(line))} stroke={HOT} strokeWidth={3} />}
            {drop && points.map((p, i) => { const f = foot(p); return <line key={i} x1={px(p[0])} y1={py(p[1])} x2={px(f[0])} y2={py(f[1])} stroke="#E3B79C" strokeWidth={0.8} />; })}
            {points.map((p, i) => <Dot key={i} x={px(p[0])} y={py(p[1])} kind={target[i]} opacity={drop ? 0.45 : 0.9} />)}
            {drop && points.map((p, i) => { const f = foot(p); return <circle key={i} cx={px(f[0])} cy={py(f[1])} r={2.6} fill={INK.text} />; })}
          </g>
        )}
      </Chart>
      <Legend items={classes.map((c, kind) => ({ label: /^\d$/.test(c) ? t('visuals.pic.grower', { n: c }) : c, kind }))} />
    </div>
  );
}

export function ClusterView({ state, label }: ViewProps<ClusterState>) {
  const { t } = useTranslation();
  const { points, group, k, target, classes, compare, joined, gaps } = state;
  const starred = k <= 12;
  const centre = Array.from({ length: starred ? k : 0 }, (_, g) => {
    const mine = points.filter((__, i) => group[i] === g);
    return [mine.reduce((s, p) => s + p[0], 0) / mine.length, mine.reduce((s, p) => s + p[1], 0) / mine.length] as XY;
  });
  const top = Math.max(...gaps.map((g) => g.d), 1);
  return (
    <div className="space-y-3">
      <Chart square x={reach(points.map((p) => p[0]))} y={reach(points.map((p) => p[1]))} xLabel="PC1" yLabel="PC2" label={label} height={340}>
        {({ px, py }) => (
          <g>
            {starred && points.map((p, i) => <line key={i} x1={px(p[0])} y1={py(p[1])} x2={px(centre[group[i]][0])} y2={py(centre[group[i]][1])} stroke={k <= 4 ? COLORS[group[i]] : '#9DB3C9'} strokeOpacity={0.35} strokeWidth={1} />)}
            {points.map((p, i) => <Dot key={i} x={px(p[0])} y={py(p[1])} kind={compare ? target[i] : group[i]} plain={!compare && k > 4} />)}
            {joined && <line x1={px(joined[0][0])} y1={py(joined[0][1])} x2={px(joined[1][0])} y2={py(joined[1][1])} stroke={INK.text} strokeWidth={4} />}
            {starred && centre.map((c, g) => (
              <g key={g}>
                <circle cx={px(c[0])} cy={py(c[1])} r={11} fill={INK.white} stroke={k <= 4 ? COLORS[g] : INK.soft} strokeWidth={2.5} />
                <text x={px(c[0])} y={py(c[1]) + 4} textAnchor="middle" fontSize={12} fontWeight={700} fill={INK.text}>{g + 1}</text>
              </g>
            ))}
          </g>
        )}
      </Chart>
      {compare && <Legend items={classes.map((c, kind) => ({ label: /^\d$/.test(c) ? t('visuals.pic.grower', { n: c }) : c, kind }))} />}
      {gaps.length > 0 && (
        <div className="mx-auto max-w-md space-y-1">
          <p className="text-xs font-medium text-nexora-text-main">{t('visuals.pic.gaps')}</p>
          <ul className="space-y-1">
            {gaps.map((g) => (
              <li key={g.k} className="flex items-center gap-2 text-xs text-nexora-text-secondary">
                <span className="w-24 shrink-0">{t('visuals.pic.to_groups', { count: g.k })}</span>
                <span aria-hidden className="h-3 flex-1 rounded bg-nexora-surface-secondary"><span className="block h-3 rounded bg-nexora-primary" style={{ width: `${(g.d / top) * 100}%` }} /></span>
                <span className="w-10 shrink-0 text-right tabular-nums">{short(g.d, 1)}</span>
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}
