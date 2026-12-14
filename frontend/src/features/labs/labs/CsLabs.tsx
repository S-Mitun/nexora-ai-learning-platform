/** Sorting, searching, search trees and heaps: every frame was recorded while our code ran on the student's numbers. */
import { useMemo, useState } from 'react';
import { Button, Select } from '../../../components/ui/primitives';
import { cn } from '../../../lib/cn';
import { heapBuild, heapPop, heapPush, height, searchRun, sortRun, treeBuild, treeDelete, treeFind, treeInsert, treePlaces, treeWalk, walkFrames, type Frame, type HeapFrame, type HeapKind, type SortFrame, type SortName, type TreeFrame, type TreeNode, type Walk } from '../engine/cs';
import { distinct, newSeed, rng } from '../engine/rng';
import { heapTask, searchTask, sortingTask, SORTS_BY_LEVEL, TASKS, treeTask } from '../engine/tasks';
import { LabFrame, type LabProps } from '../ui/LabFrame';
import { StepPlayer } from '../ui/parts';
import { Plot } from '../ui/Plot';
import { Results, useWords } from '../ui/words';
import { NumbersBox } from './NumbersBox';

function Note({ frame }: { frame: Frame }) {
  const { t } = useWords();
  return <>{t(`labs.trace.${frame.note}`, frame.vars)}</>;
}

function Choice<T extends string>({ id, what, value, options, onChange }: { id: string; what: string; value: T; options: readonly T[]; onChange: (v: T) => void }) {
  const { w } = useWords();
  return (
    <div className="space-y-1">
      <label htmlFor={id} className="text-sm font-medium">{w(what)}</label>
      <Select id={id} value={value} onChange={(e) => onChange(e.target.value as T)}>{options.map((o) => <option key={o} value={o}>{w(o)}</option>)}</Select>
    </div>
  );
}

// ---------------------------------------------------------------- sorting
function Bars({ f }: { f: SortFrame }) {
  const { w } = useWords();
  const lo = Math.min(0, ...f.a);
  const size = Math.max(1, Math.max(...f.a) - lo);
  return (
    <div>
      <div className="flex h-44 items-end gap-1" role="img" aria-label={`${w('list')}: ${f.a.join(', ')}`}>
        {f.a.map((x, i) => {
          const look = f.look.includes(i);
          const moved = f.moved.includes(i);
          const outside = f.span && (i < f.span[0] || i > f.span[1]);
          return (
            <div key={i} className={cn('flex min-w-0 flex-1 flex-col items-center justify-end', outside && 'opacity-40')} style={{ height: '100%' }}>
              <span className={cn('text-xs tabular-nums', (look || moved) && 'font-bold')}>{x}</span>
              <div className="w-full max-w-[3rem] rounded-t" style={{ height: `${6 + ((x - lo) / size) * 80}%`, backgroundColor: moved ? '#C2571A' : look ? '#8B4FB5' : f.fixed.includes(i) ? '#0E8A6A' : '#2F6DB5' }} />
            </div>
          );
        })}
      </div>
      <p className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-xs text-nexora-text-secondary">
        {[['#8B4FB5', 'comparing'], ['#C2571A', 'moved'], ['#0E8A6A', 'in_place'], ['#2F6DB5', 'waiting']].map(([c, k]) => <span key={k} className="inline-flex items-center gap-1.5"><span aria-hidden className="h-2.5 w-2.5 rounded-sm" style={{ backgroundColor: c }} />{w(k)}</span>)}
      </p>
    </div>
  );
}

export function SortingLab({ level }: LabProps) {
  const { t, w } = useWords();
  const names = SORTS_BY_LEVEL[level];
  const [picked, setName] = useState<SortName>('bubble');
  const name = names.includes(picked) ? picked : names[0];
  const [list, setList] = useState(() => distinct(7, 1, 40, rng(12)));
  const [at, setAt] = useState(0);
  const run = useMemo(() => sortRun(list, name), [list, name]);
  const index = Math.min(at, run.frames.length - 1);
  const f = run.frames[index];
  const growth = useMemo(() => {
    const r = rng(1);
    const sizes = Array.from({ length: 12 }, (_, i) => 4 + i * 4);
    const lists = sizes.map((n) => distinct(n, 1, n * 10, r));
    return names.map((s) => ({ label: s, points: lists.map((a, i) => [sizes[i], sortRun(a, s).comparisons] as [number, number]) }));
  }, [names]);
  const change = (a: number[]) => { setList(a); setAt(0); };
  const pickers = (
    <div className="grid gap-4 sm:grid-cols-2">
      <Choice id="sort-name" what="algorithm" value={name} options={names} onChange={(v) => { setName(v); setAt(0); }} />
      <NumbersBox value={list} onChange={change} min={2} max={14} generate={(seed) => distinct(8, 1, 60, rng(seed))} />
    </div>
  );
  return (
    <LabFrame labId="sorting" level={level} check={{ question: (r) => TASKS.sorting(level, r), guess: sortingTask(list, name) }} parts={{
      see: (
        <>
          <Bars f={run.frames[0]} />
          <p className="text-sm">{t(`labs.sorts.${name}`)}</p>
          <Bars f={run.frames[run.frames.length - 1]} />
        </>
      ),
      step: <>{pickers}<StepPlayer count={run.frames.length} index={index} onIndex={setAt} speed={650} caption={<Note frame={f} />}><Bars f={f} /></StepPlayer><Results items={[{ what: 'comparisons', value: f.comparisons }, { what: 'moves', value: f.moves }]} /></>,
      try: (
        <>
          {pickers}
          <table className="w-full text-left text-sm">
            <caption className="pb-1 text-left text-xs text-nexora-text-secondary">{t('labs.same_list')}</caption>
            <thead><tr className="border-b border-nexora-border"><th className="py-1 font-medium">{w('algorithm')}</th><th className="font-medium">{w('comparisons')}</th><th className="font-medium">{w('moves')}</th></tr></thead>
            <tbody>{names.map((s) => { const r = sortRun(list, s); return <tr key={s} className="border-b border-nexora-border"><td className="py-1">{w(s)}</td><td className="tabular-nums">{r.comparisons}</td><td className="tabular-nums">{r.moves}</td></tr>; })}</tbody>
          </table>
          {level !== 'easy' && <Plot label={t('labs.growth')} xLabel={w('list_size')} yLabel={w('comparisons')} floor={0} series={growth.slice(-4).map((g) => ({ ...g, label: w(g.label) }))} />}
        </>
      ),
    }} />
  );
}

// ---------------------------------------------------------------- searching
export function SearchingLab({ level }: LabProps) {
  const { t, w } = useWords();
  const [name, setName] = useState<'linear' | 'binary'>('binary');
  const [list, setList] = useState(() => distinct(12, 1, 60, rng(4)).sort((a, b) => a - b));
  const [target, setTarget] = useState(() => distinct(12, 1, 60, rng(4))[5]);
  const [at, setAt] = useState(0);
  const run = useMemo(() => searchRun(list, target, name), [list, target, name]);
  const index = Math.min(at, run.frames.length - 1);
  const f = run.frames[index];
  const Row = ({ frame }: { frame: typeof f }) => (
    <div className="flex flex-wrap gap-1.5" role="img" aria-label={`${w('list')}: ${list.join(', ')}`}>
      {list.map((x, i) => (
        <span key={i} className={cn('grid h-11 w-11 place-items-center rounded-lg border text-sm tabular-nums',
          frame.at === i ? (frame.found ? 'border-nexora-success bg-nexora-success-bg font-bold' : 'border-nexora-primary bg-nexora-surface-highlight font-bold')
            : i < frame.lo || i > frame.hi ? 'border-nexora-border bg-nexora-surface-subtle text-nexora-text-secondary line-through opacity-50' : 'border-nexora-border bg-white')}>{x}</span>
      ))}
    </div>
  );
  const pickers = (
    <div className="grid gap-4 sm:grid-cols-3">
      <Choice id="search-name" what="algorithm" value={name} options={['linear', 'binary'] as const} onChange={(v) => { setName(v); setAt(0); }} />
      <NumbersBox value={list} onChange={(a) => { setList([...a].sort((x, y) => x - y)); setAt(0); }} min={2} max={20} generate={(seed) => distinct(12, 1, 90, rng(seed))} />
      <NumbersBox label={w('target')} value={[target]} onChange={([x]) => { setTarget(x); setAt(0); }} min={1} max={1} />
    </div>
  );
  const sizes = Array.from({ length: 64 }, (_, i) => i + 1);
  const worst = (n: number, how: 'linear' | 'binary') => searchRun(Array.from({ length: n }, (_, i) => i), n, how).comparisons;
  return (
    <LabFrame labId="searching" level={level} check={{ question: (r) => TASKS.searching(level, r), guess: searchTask(list, target, name) }} parts={{
      see: <><Row frame={run.frames[run.frames.length - 1]} /><p className="text-sm">{t(`labs.searches.${name}`)}</p></>,
      step: <>{pickers}<StepPlayer count={run.frames.length} index={index} onIndex={setAt} speed={1100} caption={<Note frame={f} />}><Row frame={f} /></StepPlayer></>,
      try: (
        <>
          {pickers}
          <Results items={(['linear', 'binary'] as const).map((s) => ({ what: `${s}_count`, value: searchRun(list, target, s).comparisons }))} />
          {level !== 'easy' && <Plot label={t('labs.growth')} xLabel={w('list_size')} yLabel={w('worst_case')} floor={0} series={(['linear', 'binary'] as const).map((s) => ({ label: w(s), points: sizes.map((n) => [n, worst(n, s)]) }))} />}
        </>
      ),
    }} />
  );
}

// ---------------------------------------------------------------- trees
function Tree({ root, at, path = [], array }: { root: TreeNode | null; at?: number | null; path?: number[]; array?: number[] }) {
  const { w } = useWords();
  const places = treePlaces(root);
  if (!places.length) return <p className="py-6 text-center text-sm text-nexora-text-secondary">{w('empty_tree')}</p>;
  const cols = Math.max(...places.map((p) => p.x)) + 1;
  const rows = Math.max(...places.map((p) => p.y)) + 1;
  const X = (c: number) => 26 + c * 46;
  const Y = (r: number) => 26 + r * 56;
  const find = (k: number) => places.find((p) => p.key === k)!;
  return (
    <div className="overflow-x-auto">
      <svg viewBox={`0 0 ${X(cols - 1) + 26} ${Y(rows - 1) + 26}`} style={{ width: Math.max(240, cols * 46 + 6), maxWidth: cols > 12 ? undefined : '100%' }} className="mx-auto block h-auto" role="img" aria-label={`${w('tree')}: ${(array ?? treeWalk(root, 'levelorder')).join(', ')}`}>
        {places.map((p) => p.parent !== null && <line key={`l${p.key}`} x1={X(find(p.parent).x)} y1={Y(find(p.parent).y)} x2={X(p.x)} y2={Y(p.y)} stroke={path.includes(p.key) ? '#2F6DB5' : '#B9CFE6'} strokeWidth={path.includes(p.key) ? 3 : 2} />)}
        {places.map((p) => (
          <g key={p.key}>
            <circle cx={X(p.x)} cy={Y(p.y)} r={18} fill={at === p.key ? '#2F6DB5' : path.includes(p.key) ? '#DCEBFA' : '#FFFFFF'} stroke="#2F6DB5" strokeWidth={1.75} />
            <text x={X(p.x)} y={Y(p.y) + 4.5} textAnchor="middle" fontSize={13} fill={at === p.key ? '#FFFFFF' : '#17324D'}>{array ? array[p.key] : p.key}</text>
          </g>
        ))}
      </svg>
    </div>
  );
}

const WALKS: Walk[] = ['inorder', 'preorder', 'postorder', 'levelorder'];
type TreeAction = 'build' | 'find' | 'insert' | 'delete' | Walk;

export function BstLab({ level }: LabProps) {
  const { t, w } = useWords();
  const [keys, setKeys] = useState([50, 30, 70, 20, 40, 60, 80]);
  const [tree, setTree] = useState<TreeNode | null>(() => treeBuild([50, 30, 70, 20, 40, 60, 80]));
  const [key, setKey] = useState(60);
  const [frames, setFrames] = useState<TreeFrame[]>(() => { const f: TreeFrame[] = []; treeBuild([50, 30, 70, 20, 40, 60, 80], f); return f; });
  const [at, setAt] = useState(0);
  const f = frames[Math.min(at, frames.length - 1)];
  const size = treeWalk(tree, 'inorder').length;
  const act = (what: TreeAction) => {
    const out: TreeFrame[] = [];
    if (what === 'build') setTree(treeBuild(keys, out));
    else if (what === 'find') treeFind(tree, key, out);
    else if (what === 'insert') setTree(treeInsert(tree, key, out));
    else if (what === 'delete') setTree(treeDelete(tree, key, out));
    else out.push(...walkFrames(tree, what));
    setFrames(out);
    setAt(0);
  };
  const actions: TreeAction[] = ['find', 'insert', ...(level === 'easy' ? [] : ['delete' as const]), ...(level === 'easy' ? ['inorder' as const] : WALKS)];
  const player = frames.length > 0 && (
    <StepPlayer count={frames.length} index={Math.min(at, frames.length - 1)} onIndex={setAt} caption={<><Note frame={f} />{f.out && <span className="ml-2 tabular-nums">[{f.out.join(', ')}]</span>}</>}>
      <Tree root={f.root} at={f.at} path={f.path} />
    </StepPlayer>
  );
  const build = (a: number[]) => { const out: TreeFrame[] = []; const unique = [...new Set(a)]; setKeys(unique); setTree(treeBuild(unique, out)); setFrames(out); setAt(0); };
  return (
    <LabFrame labId="bst" level={level} check={{ question: (r) => TASKS.bst(level, r), guess: keys.length > 1 ? treeTask(keys, 'height', key) : undefined }} parts={{
      see: <><Tree root={tree} /><p className="text-sm">{t('labs.tree_rule')}</p><Results items={[{ what: 'tree_height', value: height(tree) }, { what: 'node_count', value: size }]} /></>,
      step: <><NumbersBox label={w('insert_order')} value={keys} onChange={build} min={1} max={15} generate={(s) => distinct(8, 1, 99, rng(s))} />{player}</>,
      try: (
        <>
          <NumbersBox label={w('key')} value={[key]} onChange={([k]) => setKey(k)} min={1} max={1} />
          <div className="flex flex-wrap gap-2">{actions.map((a) => <Button key={a} size="sm" variant="secondary" disabled={a === 'insert' && size >= 20} onClick={() => act(a)}>{w(`do_${a}`)}</Button>)}</div>
          {player}
          <Results items={[{ what: 'tree_height', value: height(tree) }, { what: 'node_count', value: size }, { what: 'best_height', value: Math.ceil(Math.log2(size + 1)) }]} />
        </>
      ),
    }} />
  );
}

// ---------------------------------------------------------------- heap
/** The heap drawn as a tree: the node's name is its place in the array. */
const asTree = (n: number, i = 0): TreeNode | null => (i >= n ? null : { key: i, left: asTree(n, 2 * i + 1), right: asTree(n, 2 * i + 2) });
function HeapPicture({ f }: { f: HeapFrame }) {
  const { w } = useWords();
  // places are found by walking the shape, so the order of names does not matter here
  return (
    <div className="space-y-3">
      <HeapTree a={f.a} look={f.look} />
      <div className="flex flex-wrap gap-1" role="img" aria-label={`${w('array')}: ${f.a.join(', ')}`}>
        {f.a.map((x, i) => <span key={i} className={cn('grid h-12 w-11 place-items-center rounded border text-sm tabular-nums', f.look.includes(i) ? 'border-nexora-primary bg-nexora-surface-highlight font-bold' : 'border-nexora-border bg-white')}>{x}<small className="text-[10px] text-nexora-text-secondary">{i}</small></span>)}
      </div>
    </div>
  );
}
function HeapTree({ a, look }: { a: number[]; look: number[] }) {
  const { w } = useWords();
  const shape = asTree(a.length);
  const order: number[] = [];
  const go = (t: TreeNode | null) => { if (t) { go(t.left); order.push(t.key); go(t.right); } };
  go(shape);
  if (!a.length) return <p className="py-6 text-center text-sm text-nexora-text-secondary">{w('empty_heap')}</p>;
  const X = (i: number) => 24 + order.indexOf(i) * 40;
  const Y = (i: number) => 24 + Math.floor(Math.log2(i + 1)) * 54;
  return (
    <div className="overflow-x-auto">
      <svg viewBox={`0 0 ${a.length * 40 + 8} ${Y(a.length - 1) + 24}`} style={{ width: Math.max(220, a.length * 40 + 8) }} className="mx-auto block h-auto" role="img" aria-label={`${w('heap_top')}: ${a[0]}`}>
        {a.map((_, i) => i > 0 && <line key={i} x1={X((i - 1) >> 1)} y1={Y((i - 1) >> 1)} x2={X(i)} y2={Y(i)} stroke="#B9CFE6" strokeWidth={2} />)}
        {a.map((x, i) => <g key={i}><circle cx={X(i)} cy={Y(i)} r={17} fill={look.includes(i) ? '#2F6DB5' : '#FFFFFF'} stroke="#2F6DB5" strokeWidth={1.75} /><text x={X(i)} y={Y(i) + 4.5} textAnchor="middle" fontSize={13} fill={look.includes(i) ? '#FFFFFF' : '#17324D'}>{x}</text></g>)}
      </svg>
    </div>
  );
}

export function HeapLab({ level }: LabProps) {
  const { t, w } = useWords();
  const [kind, setKind] = useState<HeapKind>('max');
  const [keys, setKeys] = useState([12, 35, 8, 41, 27, 19]);
  const start = (a: number[], k: HeapKind) => { const out: HeapFrame[] = []; const h = heapBuild(a, k, out); return { h, out }; };
  const [heap, setHeap] = useState(() => start([12, 35, 8, 41, 27, 19], 'max').h);
  const [frames, setFrames] = useState(() => start([12, 35, 8, 41, 27, 19], 'max').out);
  const [key, setKey] = useState(50);
  const [at, setAt] = useState(0);
  const again = (a: number[], k: HeapKind) => { const s = start(a, k); setKeys(a); setKind(k); setHeap(s.h); setFrames(s.out); setAt(0); };
  const act = (what: 'push' | 'pop') => {
    const out: HeapFrame[] = [];
    setHeap(what === 'push' ? heapPush(heap, key, kind, out).a : heapPop(heap, kind, out).a);
    if (out.length) { setFrames(out); setAt(0); }
  };
  const index = Math.min(at, frames.length - 1);
  const player = <StepPlayer count={frames.length} index={index} onIndex={setAt} caption={<Note frame={frames[index]} />}><HeapPicture f={frames[index]} /></StepPlayer>;
  const pickers = (
    <div className="grid gap-4 sm:grid-cols-2">
      <Choice id="heap-kind" what="heap_kind" value={`${kind}_heap` as 'max_heap' | 'min_heap'} options={['max_heap', 'min_heap'] as const} onChange={(v) => again(keys, v === 'max_heap' ? 'max' : 'min')} />
      <NumbersBox label={w('insert_order')} value={keys} onChange={(a) => again(a, kind)} min={1} max={15} generate={() => distinct(8, 1, 99, rng(newSeed()))} />
    </div>
  );
  return (
    <LabFrame labId="heap" level={level} check={{ question: (r) => TASKS.heap(level, r), guess: heapTask(keys, kind, 'swaps') }} parts={{
      see: <><HeapPicture f={{ note: '', a: heap, look: heap.length ? [0] : [], swaps: 0 }} /><p className="text-sm">{t(`labs.heap_rule_${kind}`)}</p></>,
      step: <>{pickers}{player}</>,
      try: (
        <>
          {pickers}
          <div className="flex flex-wrap items-end gap-2">
            <div className="w-32"><NumbersBox label={w('key')} value={[key]} onChange={([k]) => setKey(k)} min={1} max={1} /></div>
            <Button size="sm" variant="secondary" disabled={heap.length >= 15} onClick={() => act('push')}>{w('do_push')}</Button>
            <Button size="sm" variant="secondary" disabled={!heap.length} onClick={() => act('pop')}>{w('do_pop')}</Button>
          </div>
          {player}
        </>
      ),
    }} />
  );
}
