/** Graph search step by step: breadth first, depth first, Dijkstra and A*. Our own code, checked in tests against every
 * shortest path worked out another way. */
import { EASY, FROM_DIFFICULT, FROM_MODERATE, short, type Frame } from './frames';

export interface GraphNode { id: string; x: number; y: number }
export interface GraphEdge { a: string; b: string; w: number }
export interface Graph { nodes: GraphNode[]; edges: GraphEdge[]; start: string; goal: string }
export type Status = 'new' | 'waiting' | 'now' | 'done';
export interface GraphState {
  graph: Graph; weighted: boolean;
  status: Record<string, Status>;
  labels: Record<string, string>;     // under each place: steps or cost
  tree: [string, string][];           // how each place was first (or best) reached
  edge?: [string, string];            // the road looked at now
  path: string[];
}

const far = (a: GraphNode, b: GraphNode) => Math.hypot(a.x - b.x, a.y - b.y);

/** Places on a grid; a road is never shorter than the straight line, so the straight line is a safe estimate for A*. */
function build(places: [string, number, number][], roads: [string, string, number][], start: string, goal: string): Graph {
  const nodes = places.map(([id, x, y]) => ({ id, x, y }));
  const at = (id: string) => nodes.find((n) => n.id === id)!;
  return { nodes, start, goal, edges: roads.map(([a, b, extra]) => ({ a, b, w: Math.ceil(far(at(a), at(b)) - 1e-9) + extra })) };
}

export const GRAPHS: Record<string, Graph> = {
  town: build(
    [['A', 0, 3], ['B', 3, 0], ['C', 3, 5], ['D', 6, 2], ['E', 6, 6], ['F', 9, 0], ['G', 10, 4]],
    [['A', 'B', 0], ['A', 'C', 0], ['B', 'D', 1], ['C', 'D', 0], ['C', 'E', 0], ['B', 'F', 0], ['D', 'G', 0], ['E', 'G', 3], ['F', 'G', 0]],
    'A', 'G'),
  grid: build(
    [['A', 0, 0], ['B', 4, 0], ['C', 8, 0], ['D', 0, 3], ['E', 4, 3], ['F', 8, 3], ['G', 0, 6], ['H', 4, 6], ['I', 8, 6]],
    [['A', 'B', 1], ['B', 'C', 0], ['A', 'D', 0], ['D', 'E', 0], ['B', 'E', 4], ['E', 'F', 3], ['C', 'F', 2], ['D', 'G', 0], ['E', 'H', 0], ['G', 'H', 1], ['H', 'I', 0], ['F', 'I', 1]],
    'A', 'I'),
};

/** Neighbours in letter order, so the picture is the same every time. */
export function neighbours(g: Graph, id: string): { id: string; w: number }[] {
  return g.edges.flatMap((e) => (e.a === id ? [{ id: e.b, w: e.w }] : e.b === id ? [{ id: e.a, w: e.w }] : []))
    .sort((p, q) => (p.id < q.id ? -1 : 1));
}

const list = (ids: string[]) => (ids.length ? ids.join(', ') : '·');

export function bfs(g: Graph): Frame<GraphState>[] {
  const frames: Frame<GraphState>[] = [];
  const steps: Record<string, number> = { [g.start]: 0 };
  const status: Record<string, Status> = { ...Object.fromEntries(g.nodes.map((n) => [n.id, 'new' as Status])), [g.start]: 'waiting' };
  const tree: [string, string][] = [];
  const queue = [g.start];
  const order: string[] = [];
  const add = (key: string, values: Record<string, string | number>, more: Partial<Frame<GraphState>> = {}, edge?: [string, string]) =>
    frames.push({
      say: { key, values }, ...more, facts: [['queue', list(queue)], ['visited', list(order)]],
      state: { graph: g, weighted: false, status: { ...status }, tree: [...tree], edge, path: [],
        labels: Object.fromEntries(Object.entries(steps).map(([k, v]) => [k, String(v)])) },
    });
  add('bfs_start', { n: g.start });
  while (queue.length) {
    const n = queue.shift()!;
    status[n] = 'now';
    order.push(n);
    add('bfs_take', { n });
    const fresh: string[] = [];
    for (const m of neighbours(g, n)) {
      if (steps[m.id] !== undefined) { add('bfs_seen', { n: m.id }, { lv: FROM_DIFFICULT }, [n, m.id]); continue; }
      steps[m.id] = steps[n] + 1;
      status[m.id] = 'waiting';
      tree.push([n, m.id]);
      queue.push(m.id);
      fresh.push(m.id);
      add('bfs_new', { n: m.id, d: steps[m.id] }, { lv: FROM_MODERATE, work: `${steps[n]} + 1 = ${steps[m.id]}` }, [n, m.id]);
    }
    if (fresh.length) add('bfs_fresh', { list: list(fresh) }, { lv: EASY });
    status[n] = 'done';
  }
  add('bfs_done', { list: order.join(' → ') });
  return frames;
}

export function dfs(g: Graph): Frame<GraphState>[] {
  const frames: Frame<GraphState>[] = [];
  const status: Record<string, Status> = Object.fromEntries(g.nodes.map((n) => [n.id, 'new' as Status]));
  const tree: [string, string][] = [];
  const stack: string[] = [];
  const order: string[] = [];
  const add = (key: string, values: Record<string, string | number>, more: Partial<Frame<GraphState>> = {}, edge?: [string, string]) =>
    frames.push({
      say: { key, values }, ...more, facts: [['stack', list(stack)], ['visited', list(order)]],
      state: { graph: g, weighted: false, status: { ...status }, tree: [...tree], edge, path: [],
        labels: Object.fromEntries(order.map((id, i) => [id, String(i + 1)])) },
    });
  const visit = (n: string, from?: string) => {
    if (from) status[from] = 'waiting';
    stack.push(n);
    order.push(n);
    status[n] = 'now';
    add(from ? 'dfs_go' : 'dfs_start', { n, from: from ?? '' }, {}, from ? [from, n] : undefined);
    for (const m of neighbours(g, n)) {
      if (m.id === from) continue;
      if (order.includes(m.id)) { add('dfs_seen', { n: m.id }, { lv: FROM_DIFFICULT }, [n, m.id]); continue; }
      tree.push([n, m.id]);
      visit(m.id, n);
      status[n] = 'now';
      add('dfs_back', { n, from: m.id }, { lv: FROM_MODERATE }, [m.id, n]);
    }
    stack.pop();
    status[n] = 'done';
  };
  visit(g.start);
  add('dfs_done', { list: order.join(' → ') });
  return frames;
}

/** Dijkstra, or A* when `guess` (straight line to the goal) is used. */
export function cheapest(g: Graph, guess: boolean): Frame<GraphState>[] {
  const frames: Frame<GraphState>[] = [];
  const at = (id: string) => g.nodes.find((n) => n.id === id)!;
  const h = (id: string) => (guess ? far(at(id), at(g.goal)) : 0);
  const cost: Record<string, number> = { [g.start]: 0 };
  const via: Record<string, string> = {};
  const status: Record<string, Status> = { ...Object.fromEntries(g.nodes.map((n) => [n.id, 'new' as Status])), [g.start]: 'waiting' };
  const done: string[] = [];
  let path: string[] = [];
  const open = () => Object.keys(cost).filter((id) => !done.includes(id)).sort((a, b) => (cost[a] + h(a)) - (cost[b] + h(b)) || (a < b ? -1 : 1));
  const tag = (id: string) => (guess ? `${cost[id]} + ${short(h(id), 1)}` : String(cost[id]));
  const add = (key: string, values: Record<string, string | number>, more: Partial<Frame<GraphState>> = {}, edge?: [string, string]) =>
    frames.push({
      say: { key, values }, ...more, facts: [['open', list(open().map((id) => `${id} (${tag(id)})`))], ['finished', list(done)]],
      state: { graph: g, weighted: true, status: { ...status }, edge, path: [...path], tree: Object.entries(via).map(([to, from]) => [from, to]),
        labels: Object.fromEntries(Object.keys(cost).map((id) => [id, tag(id)])) },
    });
  add(guess ? 'astar_start' : 'dij_start', { n: g.start, goal: g.goal });
  while (open().length) {
    const n = open()[0];
    status[n] = 'now';
    done.push(n);
    add(guess ? 'astar_take' : 'dij_take', { n, c: short(cost[n] + h(n), 1) }, guess ? { work: `${cost[n]} + ${short(h(n), 1)} = ${short(cost[n] + h(n), 1)}` } : {});
    if (n === g.goal) {
      path = [n];
      while (path[0] !== g.start) path.unshift(via[path[0]]);
      add(guess ? 'astar_done' : 'dij_done', { list: path.join(' → '), c: cost[n], n: done.length });
      return frames;
    }
    const better: string[] = [];
    for (const m of neighbours(g, n)) {
      if (done.includes(m.id)) continue;
      const c = cost[n] + m.w;
      const old = cost[m.id];
      const work = `${cost[n]} + ${m.w} = ${c}${old === undefined ? '' : c < old ? ` < ${old}` : ` ≥ ${old}`}`;
      if (old !== undefined && c >= old) { add('dij_keep', { n: m.id, old }, { lv: FROM_DIFFICULT, work }, [n, m.id]); continue; }
      cost[m.id] = c;
      via[m.id] = n;
      status[m.id] = 'waiting';
      better.push(m.id);
      add(old === undefined ? 'dij_first' : 'dij_better', { n: m.id, c, old: old ?? '', from: n }, { lv: FROM_MODERATE, work }, [n, m.id]);
    }
    if (better.length) add('dij_wrote', { list: list(better) }, { lv: EASY });
    status[n] = 'done';
  }
  return frames;
}
