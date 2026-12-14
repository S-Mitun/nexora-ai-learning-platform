/** Moving pictures for the formula labs. Every position is the engine's own number; nothing here is decoration only. */
import { useEffect, useRef, useState, type FC } from 'react';
import { Pause, Play } from 'lucide-react';
import { Button } from '../../../components/ui/primitives';
import { num, type Values } from '../engine/expr';
import { flight, swing } from '../engine/science';
import { useWords } from '../ui/words';

const still = () => typeof window.matchMedia === 'function' && window.matchMedia('(prefers-reduced-motion: reduce)').matches;

/** 0 to 1 over `ms`, started by the student. With reduced motion it jumps to the end. */
function useClock(ms: number, loop = false): { at: number; running: boolean; toggle: () => void } {
  const [at, setAt] = useState(0);
  const [running, setRunning] = useState(false);
  const from = useRef(0);
  useEffect(() => {
    if (!running) return undefined;
    let id = 0;
    const start = performance.now() - from.current * ms;
    const tick = (now: number) => {
      const x = (now - start) / ms;
      if (x >= 1 && !loop) { setAt(1); from.current = 0; setRunning(false); return; }
      from.current = x % 1;
      setAt(x % 1);
      id = requestAnimationFrame(tick);
    };
    id = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(id);
  }, [running, ms, loop]);
  return { at, running, toggle: () => { if (!running && still()) { setAt(1); return; } setRunning((r) => !r); } };
}

function PlayButton({ clock }: { clock: ReturnType<typeof useClock> }) {
  const { t } = useWords();
  return (
    <Button size="sm" variant="secondary" onClick={clock.toggle}
            icon={clock.running ? <Pause className="h-4 w-4" aria-hidden /> : <Play className="h-4 w-4" aria-hidden />}>
      {clock.running ? t('labs.ui.pause') : t('labs.ui.play')}
    </Button>
  );
}

const Label = ({ x, y, children, anchor = 'middle' }: { x: number; y: number; children: string; anchor?: 'start' | 'middle' | 'end' }) =>
  <text x={x} y={y} textAnchor={anchor} fontSize={12} fill="#17324D">{children}</text>;

const Arrow = ({ x1, y1, x2, y2, color = '#C2571A' }: { x1: number; y1: number; x2: number; y2: number; color?: string }) => {
  const a = Math.atan2(y2 - y1, x2 - x1);
  const head = (d: number) => `${x2 - 8 * Math.cos(a + d)},${y2 - 8 * Math.sin(a + d)}`;
  return <g stroke={color} fill={color}><line x1={x1} y1={y1} x2={x2} y2={y2} strokeWidth={2} /><polygon points={`${x2},${y2} ${head(0.45)} ${head(-0.45)}`} stroke="none" /></g>;
};

const Projectile: FC<{ env: Values }> = ({ env: v }) => {
  const { w } = useWords();
  const clock = useClock(2200);
  const drag = v.k > 0 ? flight(v.u, v.a, v.h, v.g, v.k) : null;
  const scale = Math.min(520 / Math.max(v.R, 1), 210 / Math.max(v.H, 1));
  const px = (x: number) => 50 + x * scale;
  const py = (y: number) => 240 - y * scale;
  const t = clock.at * v.T;
  const place = (s: number) => [v.vx * s, Math.max(0, v.h + v.vy * s - (v.g * s * s) / 2)];
  const [x, y] = place(t);
  const path = Array.from({ length: 61 }, (_, i) => place((v.T * i) / 60).map((c, j) => (j ? py(c) : px(c)).toFixed(1)).join(',')).join(' ');
  const arrow = 46 / Math.max(v.u, 1);
  return (
    <div className="space-y-2">
      <svg viewBox="0 0 620 275" className="h-auto w-full" role="img" aria-label={`${w('range')} ${num(v.R)} m, ${w('max_height')} ${num(v.H)} m`}>
        <line x1={20} x2={600} y1={240} y2={240} stroke="#9DB3C9" strokeWidth={2} />
        {v.h > 0 && <rect x={34} y={py(v.h)} width={16} height={240 - py(v.h)} fill="#DCEBFA" stroke="#B9CFE6" />}
        <polyline points={path} fill="none" stroke="#2F6DB5" strokeWidth={2} strokeDasharray="5 4" />
        {drag && <polyline points={drag.path.map(([a, b]) => `${px(a)},${py(b)}`).join(' ')} fill="none" stroke="#C2571A" strokeWidth={2} />}
        <Arrow x1={px(x)} y1={py(y)} x2={px(x) + v.vx * arrow} y2={py(y)} color="#0E8A6A" />
        {Math.abs((v.vy - v.g * t) * arrow) > 4 && <Arrow x1={px(x)} y1={py(y)} x2={px(x)} y2={py(y) - (v.vy - v.g * t) * arrow} />}
        <circle cx={px(x)} cy={py(y)} r={7} fill="#17324D" />
        <Label x={px(v.R)} y={260}>{`${num(v.R)} m`}</Label>
        <Label x={px((v.vx * v.vy) / v.g)} y={Math.max(14, py(v.H) - 12)}>{`${num(v.H)} m`}</Label>
      </svg>
      <div className="flex flex-wrap items-center gap-3 text-xs text-nexora-text-secondary"><PlayButton clock={clock} /><span>{w('time')}: {num(t, 3)} s</span><span style={{ color: '#0E8A6A' }}>→ {w('speed_across')}</span><span style={{ color: '#C2571A' }}>↑ {w('speed_up')}</span></div>
    </div>
  );
};

const Pendulum: FC<{ env: Values }> = ({ env: v }) => {
  const { w } = useWords();
  const turns = 4;
  const clock = useClock(Math.min(12000, Math.max(3000, turns * v.T * 1000)), true);
  const path = swing(v.L, v.g, v.A, v.c, turns * v.T, 200);
  const angle = (path[Math.min(200, Math.round(clock.at * 200))][1] * Math.PI) / 180;
  const len = 60 + (v.L / 3) * 130;
  const [x, y] = [310 + len * Math.sin(angle), 30 + len * Math.cos(angle)];
  return (
    <div className="space-y-2">
      <svg viewBox="0 0 620 250" className="h-auto w-full" role="img" aria-label={`${w('period')} ${num(v.T)} s`}>
        <line x1={250} x2={370} y1={30} y2={30} stroke="#526B84" strokeWidth={4} />
        <line x1={310} x2={310} y1={30} y2={30 + len + 14} stroke="#D7E5F5" strokeWidth={2} strokeDasharray="4 4" />
        <line x1={310} y1={30} x2={x} y2={y} stroke="#17324D" strokeWidth={2} />
        <circle cx={x} cy={y} r={13} fill="#2F6DB5" />
        <Label x={330 + len * 0.1} y={50 + len / 2} anchor="start">{`${num(v.L)} m`}</Label>
      </svg>
      <div className="flex flex-wrap items-center gap-3 text-xs text-nexora-text-secondary"><PlayButton clock={clock} /><span>{w('period')}: {num(v.T)} s</span></div>
    </div>
  );
};

const Lens: FC<{ env: Values }> = ({ env: v }) => {
  const { w, t } = useWords();
  const far = Math.max(v.d, Math.min(Math.abs(v.v), 150), 2 * Math.abs(v.f)) * 1.1;
  const scale = 290 / far;
  const tall = Math.min(14, 90 / Math.max(v.h, Math.min(Math.abs(v.m * v.h), 24)));
  const X = (x: number) => 310 + x * scale;
  const Y = (y: number) => 120 - y * tall;
  const hi = v.m * v.h;
  const seen = Math.abs(v.v) <= 150;
  const real = v.v > 0;
  const end = real ? Math.min(far, v.v * 1.02) : far * 0.75;
  // ray 1: parallel, then through the focus; ray 2: straight through the middle
  const slope1 = -v.h / v.f;
  const slope2 = -v.h / v.d;
  return (
    <div className="space-y-2">
      <svg viewBox="0 0 620 245" className="h-auto w-full" role="img" aria-label={`${w('image_distance')} ${num(v.v)} cm, ${w('magnification')} ${num(v.m)}`}>
        <line x1={10} x2={610} y1={120} y2={120} stroke="#9DB3C9" />
        {v.f > 0 ? <ellipse cx={310} cy={120} rx={9} ry={100} fill="#DCEBFA" stroke="#2F6DB5" />
          : <path d="M300 20 Q310 120 300 220 L320 220 Q310 120 320 20 Z" fill="#DCEBFA" stroke="#2F6DB5" />}
        {[-1, 1].map((s) => <g key={s}><circle cx={X(s * Math.abs(v.f))} cy={120} r={3.5} fill="#17324D" /><Label x={X(s * Math.abs(v.f))} y={138}>F</Label></g>)}
        <g stroke="#C2571A" strokeWidth={1.75} fill="none">
          <polyline points={`${X(-v.d)},${Y(v.h)} 310,${Y(v.h)} ${X(end)},${Y(v.h + slope1 * end)}`} />
          <polyline points={`${X(-v.d)},${Y(v.h)} ${X(end)},${Y(slope2 * end)}`} />
          {!real && seen && <g strokeDasharray="5 4" opacity={0.7}><line x1={310} y1={Y(v.h)} x2={X(v.v)} y2={Y(hi)} /><line x1={310} y1={120} x2={X(v.v)} y2={Y(hi)} /></g>}
        </g>
        <Arrow x1={X(-v.d)} y1={120} x2={X(-v.d)} y2={Y(v.h)} color="#2F6DB5" />
        {seen && <g opacity={real ? 1 : 0.65}><Arrow x1={X(v.v)} y1={120} x2={X(v.v)} y2={Y(hi)} color="#0E8A6A" /></g>}
        <Label x={X(-v.d)} y={Y(0) + 34}>{w('object')}</Label>
        {seen && <Label x={X(v.v)} y={Y(0) + (hi < 0 ? -8 : 34)}>{w('image')}</Label>}
      </svg>
      <p className="text-sm">{t(real ? 'labs.lens_real' : 'labs.lens_virtual')} {t(v.m < 0 ? 'labs.lens_inverted' : 'labs.lens_upright')}</p>
    </div>
  );
};

const Resistor = ({ x, y, name, down }: { x: number; y: number; name: string; down?: string }) => (
  <g>
    <rect x={x - 34} y={y - 11} width={68} height={22} rx={3} fill="#F7FAFF" stroke="#2F6DB5" strokeWidth={2} />
    <Label x={x} y={y + 4.5}>{name}</Label>
    {down && <text x={x} y={y + 28} textAnchor="middle" fontSize={11} fill="#526B84">{down}</text>}
  </g>
);
const Circuit: FC<{ env: Values }> = ({ env: v }) => {
  const { w } = useWords();
  const three = v.R !== undefined;
  const wire = { fill: 'none', stroke: '#17324D', strokeWidth: 2 };
  return (
    <svg viewBox="0 0 620 230" className="h-auto w-full" role="img" aria-label={`${w(v.w === 1 ? 'series' : 'parallel')}. ${w('current')} ${num(v.I)} A`}>
      <path d="M90 100 V50 H540 V190 H90 V140" {...wire} />
      <line x1={66} x2={114} y1={100} y2={100} stroke="#17324D" strokeWidth={2} />
      <line x1={76} x2={104} y1={116} y2={116} stroke="#17324D" strokeWidth={5} />
      <line x1={90} x2={90} y1={116} y2={142} stroke="#17324D" strokeWidth={2} />
      <Label x={46} y={113}>{`${num(v.V)} V`}</Label>
      {v.w === 1 ? (
        <>
          <Resistor x={210} y={50} name={`${num(v.R1)} Ω`} down={`${num(v.V1)} V`} />
          <Resistor x={350} y={50} name={`${num(v.R2)} Ω`} down={`${num(v.V2)} V`} />
        </>
      ) : (
        <>
          <rect x={160} y={44} width={220} height={12} fill="#FFFFFF" />
          <path d="M160 50 V24 H380 V50 M160 50 V84 H380 V50" {...wire} />
          <Resistor x={270} y={24} name={`${num(v.R1)} Ω`} />
          <Resistor x={270} y={84} name={`${num(v.R2)} Ω`} />
          <text x={392} y={28} fontSize={11} fill="#526B84">{`${num(v.I1)} A`}</text>
          <text x={392} y={90} fontSize={11} fill="#526B84">{`${num(v.I2)} A`}</text>
        </>
      )}
      {three && <Resistor x={480} y={50} name={`${num(v.R3)} Ω`} />}
      <Arrow x1={250} y1={190} x2={215} y2={190} />
      <Label x={330} y={212}>{`${w('current')}: ${num(v.I)} A`}</Label>
    </svg>
  );
};

/** 100 dots, each one hundredth of the starting amount: how many are left at this time. */
const Kinetics: FC<{ env: Values }> = ({ env: v }) => {
  const { w } = useWords();
  const left = Math.round((v.At / v.A0) * 100);
  // a fixed shuffle (37 has no factor in common with 100), so dots leave from all over the box
  return (
    <div className="space-y-2">
      <svg viewBox="0 0 420 180" className="mx-auto h-auto w-full max-w-md" role="img" aria-label={`${w('percent_left')}: ${left}%`}>
        {Array.from({ length: 100 }, (_, i) => {
          const on = (i * 37) % 100 < left;
          return <circle key={i} cx={20 + (i % 20) * 20} cy={22 + Math.floor(i / 20) * 34} r={7} fill={on ? '#2F6DB5' : '#FFFFFF'} stroke={on ? '#2F6DB5' : '#B9CFE6'} strokeWidth={1.5} />;
        })}
      </svg>
      <p className="text-center text-sm">{w('percent_left')}: <b>{num((v.At / v.A0) * 100, 3)}%</b> · {w('time')}: {num(v.t)} s</p>
    </div>
  );
};

export const SCENES: Record<string, FC<{ env: Values }>> = { projectile: Projectile, pendulum: Pendulum, lens: Lens, circuit: Circuit, kinetics: Kinetics };
