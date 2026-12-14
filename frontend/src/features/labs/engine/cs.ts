/**
 * Computer science engines (17R): every step of the picture is recorded while our own code really runs the algorithm.
 * `note` names a sentence in labs.trace.* and `vars` holds the numbers in it.
 */
import type { WorkStep } from './model';

export interface Frame { note: string; vars?: Record<string, string | number> }

// ---------------------------------------------------------------- sorting
export type SortName = 'bubble' | 'selection' | 'insertion' | 'merge' | 'quick' | 'heapsort';
export const SORTS: SortName[] = ['bubble', 'selection', 'insertion', 'merge', 'quick', 'heapsort'];
export interface SortFrame extends Frame { a: number[]; look: number[]; moved: number[]; fixed: number[]; span?: [number, number]; comparisons: number; moves: number }
export interface SortRun { frames: SortFrame[]; comparisons: number; moves: number; passes: number[]; sorted: number[] }

/** Runs one sort and keeps a frame for every comparison and every change. `passes` counts comparisons per pass. */
export function sortRun(input: number[], name: SortName): SortRun {
  const a = [...input];
  const n = a.length;
  const frames: SortFrame[] = [];
  const fixed = new Set<number>();
  const passes: number[] = [];
  let comparisons = 0;
  let moves = 0;
  let span: [number, number] | undefined;
  const put = (note: string, vars?: Frame['vars'], look: number[] = [], moved: number[] = []) =>
    frames.push({ a: [...a], look, moved, fixed: [...fixed], span, comparisons, moves, note, vars });
  const less = (i: number, j: number) => { // is a[i] < a[j]
    comparisons += 1;
    put('compare', { a: a[i], b: a[j] }, [i, j]);
    return a[i] < a[j];
  };
  const swap = (i: number, j: number) => {
    if (i === j) return;
    [a[i], a[j]] = [a[j], a[i]];
    moves += 1;
    put('swap', { a: a[j], b: a[i] }, [], [i, j]);
  };
  const pass = (fn: () => void) => { const before = comparisons; fn(); passes.push(comparisons - before); };

  put('start', { n });
  if (name === 'bubble') {
    for (let end = n - 1; end > 0; end -= 1) {
      let changed = false;
      pass(() => { for (let i = 0; i < end; i += 1) if (less(i + 1, i)) { swap(i, i + 1); changed = true; } });
      fixed.add(end);
      put('placed', { a: a[end] });
      if (!changed) { put('no_swaps'); break; }
    }
  } else if (name === 'selection') {
    for (let i = 0; i < n - 1; i += 1) {
      let best = i;
      pass(() => { for (let j = i + 1; j < n; j += 1) if (less(j, best)) { best = j; put('new_min', { a: a[j] }, [j]); } });
      swap(i, best);
      fixed.add(i);
      put('placed', { a: a[i] });
    }
  } else if (name === 'insertion') {
    for (let i = 1; i < n; i += 1) {
      put('take', { a: a[i] }, [i]);
      pass(() => { for (let j = i; j > 0 && less(j, j - 1); j -= 1) swap(j, j - 1); });
    }
  } else if (name === 'merge') {
    const sort = (lo: number, hi: number) => {
      if (lo >= hi) return;
      const mid = (lo + hi) >> 1;
      span = [lo, hi];
      put('split', { left: a.slice(lo, mid + 1).join(', '), right: a.slice(mid + 1, hi + 1).join(', ') });
      sort(lo, mid);
      sort(mid + 1, hi);
      span = [lo, hi];
      pass(() => {
        const out: number[] = [];
        let i = lo;
        let j = mid + 1;
        while (i <= mid && j <= hi) { if (less(j, i)) { out.push(a[j]); j += 1; } else { out.push(a[i]); i += 1; } }
        while (i <= mid) { out.push(a[i]); i += 1; }
        while (j <= hi) { out.push(a[j]); j += 1; }
        out.forEach((x, k) => { a[lo + k] = x; });
        moves += out.length;
      });
      put('merged', { list: a.slice(lo, hi + 1).join(', ') }, [], Array.from({ length: hi - lo + 1 }, (_, k) => lo + k));
    };
    sort(0, n - 1);
  } else if (name === 'quick') {
    const sort = (lo: number, hi: number) => {
      if (lo > hi) return;
      if (lo === hi) { fixed.add(lo); return; }
      span = [lo, hi];
      put('pivot', { a: a[hi] }, [hi]);
      let at = lo;
      pass(() => { for (let i = lo; i < hi; i += 1) if (less(i, hi)) { swap(i, at); at += 1; } });
      swap(at, hi);
      fixed.add(at);
      put('placed', { a: a[at] });
      sort(lo, at - 1);
      sort(at + 1, hi);
    };
    sort(0, n - 1);
  } else {
    const sink = (at: number, size: number) => {
      for (let i = at; ;) {
        let top = i;
        const l = 2 * i + 1;
        if (l < size && less(top, l)) top = l;
        if (l + 1 < size && less(top, l + 1)) top = l + 1;
        if (top === i) return;
        swap(i, top);
        i = top;
      }
    };
    pass(() => { for (let i = (n >> 1) - 1; i >= 0; i -= 1) sink(i, n); });
    put('heap_ready');
    for (let end = n - 1; end > 0; end -= 1) {
      pass(() => { swap(0, end); fixed.add(end); sink(0, end); });
    }
  }
  a.forEach((_, i) => fixed.add(i));
  span = undefined;
  put('sorted', { comparisons, moves });
  return { frames, comparisons, moves, passes, sorted: a };
}

// ---------------------------------------------------------------- searching
export interface SearchFrame extends Frame { lo: number; hi: number; at: number | null; found: boolean; comparisons: number }

/** Linear search on the list as given; binary search on a sorted list. */
export function searchRun(a: number[], target: number, name: 'linear' | 'binary'): { frames: SearchFrame[]; comparisons: number; index: number; looked: number[] } {
  const frames: SearchFrame[] = [];
  let comparisons = 0;
  let lo = 0;
  let hi = a.length - 1;
  const looked: number[] = [];
  const put = (note: string, at: number | null, found = false, vars?: Frame['vars']) => frames.push({ note, vars, lo, hi, at, found, comparisons });
  put('search_start', null, false, { target, n: a.length });
  while (lo <= hi) {
    const at = name === 'linear' ? lo : (lo + hi) >> 1;
    comparisons += 1;
    looked.push(at);
    if (a[at] === target) {
      put('found', at, true, { a: a[at], at: at + 1, comparisons });
      return { frames, comparisons, index: at, looked };
    }
    put(name === 'linear' ? 'not_here' : a[at] < target ? 'go_right' : 'go_left', at, false, { a: a[at], target });
    if (name === 'linear' || a[at] < target) lo = at + 1; else hi = at - 1;
  }
  put('not_found', null, false, { target, comparisons });
  return { frames, comparisons, index: -1, looked };
}

// ---------------------------------------------------------------- binary search tree
export interface TreeNode { key: number; left: TreeNode | null; right: TreeNode | null }
export interface TreeFrame extends Frame { root: TreeNode | null; at: number | null; path: number[]; out?: number[] }
export type Walk = 'inorder' | 'preorder' | 'postorder' | 'levelorder';

const copy = (t: TreeNode | null): TreeNode | null => t && { key: t.key, left: copy(t.left), right: copy(t.right) };
export const height = (t: TreeNode | null): number => (t ? 1 + Math.max(height(t.left), height(t.right)) : 0);

/** Walks down from the root to `key`, with a frame for every comparison. */
export function treeFind(root: TreeNode | null, key: number, frames: TreeFrame[] = []): { frames: TreeFrame[]; path: number[]; found: boolean } {
  const path: number[] = [];
  let at = root;
  while (at) {
    path.push(at.key);
    if (at.key === key) {
      frames.push({ note: 'tree_found', vars: { a: key, comparisons: path.length }, root: copy(root), at: at.key, path: [...path] });
      return { frames, path, found: true };
    }
    frames.push({ note: key < at.key ? 'tree_left' : 'tree_right', vars: { a: key, b: at.key }, root: copy(root), at: at.key, path: [...path] });
    at = key < at.key ? at.left : at.right;
  }
  frames.push({ note: 'tree_missing', vars: { a: key }, root: copy(root), at: null, path: [...path] });
  return { frames, path, found: false };
}

export function treeInsert(root: TreeNode | null, key: number, frames: TreeFrame[] = []): TreeNode {
  const { path, found } = treeFind(root, key, frames);
  if (found) return root!;
  frames.pop(); // "not in the tree" becomes "so it goes here"
  const next = copy(root);
  const leaf: TreeNode = { key, left: null, right: null };
  let out: TreeNode = leaf;
  if (next) {
    out = next;
    let at = next;
    for (const p of path.slice(1)) at = p < at.key ? at.left! : at.right!;
    if (key < at.key) at.left = leaf; else at.right = leaf;
  }
  frames.push({ note: path.length ? (key < path[path.length - 1] ? 'tree_put_left' : 'tree_put_right') : 'tree_root', vars: { a: key, b: path[path.length - 1] ?? '' }, root: copy(out), at: key, path: [...path, key] });
  return out;
}

export function treeBuild(keys: number[], frames?: TreeFrame[]): TreeNode | null {
  return keys.reduce<TreeNode | null>((root, k) => treeInsert(root, k, frames ?? []), null);
}

/** Deletes a key: a leaf goes, one child moves up, two children take the next larger key. */
export function treeDelete(root: TreeNode | null, key: number, frames: TreeFrame[] = []): TreeNode | null {
  const { path, found } = treeFind(root, key, frames);
  if (!found) return root;
  const cut = (t: TreeNode | null, k: number): TreeNode | null => {
    if (!t) return null;
    if (k < t.key) return { ...t, left: cut(t.left, k) };
    if (k > t.key) return { ...t, right: cut(t.right, k) };
    if (!t.left || !t.right) return t.left ?? t.right;
    let next = t.right;
    while (next.left) next = next.left;
    frames.push({ note: 'tree_next', vars: { a: k, b: next.key }, root: copy(root), at: next.key, path });
    return { key: next.key, left: t.left, right: cut(t.right, next.key) };
  };
  const out = cut(copy(root), key);
  frames.push({ note: 'tree_gone', vars: { a: key }, root: copy(out), at: null, path: [] });
  return out;
}

export function treeWalk(root: TreeNode | null, how: Walk): number[] {
  if (how === 'levelorder') {
    const out: number[] = [];
    let row = root ? [root] : [];
    while (row.length) {
      out.push(...row.map((t) => t.key));
      row = row.flatMap((t) => [t.left, t.right].filter((x): x is TreeNode => x !== null));
    }
    return out;
  }
  const go = (t: TreeNode | null): number[] => (!t ? [] : how === 'inorder' ? [...go(t.left), t.key, ...go(t.right)]
    : how === 'preorder' ? [t.key, ...go(t.left), ...go(t.right)] : [...go(t.left), ...go(t.right), t.key]);
  return go(root);
}

export function walkFrames(root: TreeNode | null, how: Walk): TreeFrame[] {
  const order = treeWalk(root, how);
  return order.map((k, i) => ({ note: 'visit', vars: { a: k, n: i + 1 }, root: copy(root), at: k, path: order.slice(0, i), out: order.slice(0, i + 1) }));
}

/** Where to draw each node: columns by in-order position, rows by depth. */
export function treePlaces(root: TreeNode | null): { key: number; x: number; y: number; parent: number | null }[] {
  const out: { key: number; x: number; y: number; parent: number | null }[] = [];
  const order = treeWalk(root, 'inorder');
  const go = (t: TreeNode | null, depth: number, parent: number | null) => {
    if (!t) return;
    out.push({ key: t.key, x: order.indexOf(t.key), y: depth, parent });
    go(t.left, depth + 1, t.key);
    go(t.right, depth + 1, t.key);
  };
  go(root, 0, null);
  return out;
}

// ---------------------------------------------------------------- heap
export interface HeapFrame extends Frame { a: number[]; look: number[]; swaps: number }
export type HeapKind = 'min' | 'max';

export function heapPush(a: number[], key: number, kind: HeapKind, frames: HeapFrame[] = []): { a: number[]; swaps: number } {
  const h = [...a, key];
  const above = (x: number, y: number) => (kind === 'min' ? x < y : x > y);
  let swaps = 0;
  let i = h.length - 1;
  frames.push({ note: 'heap_add', vars: { a: key }, a: [...h], look: [i], swaps });
  while (i > 0) {
    const up = (i - 1) >> 1;
    if (!above(h[i], h[up])) { frames.push({ note: 'heap_stay', vars: { a: h[i], b: h[up] }, a: [...h], look: [i, up], swaps }); break; }
    [h[i], h[up]] = [h[up], h[i]];
    swaps += 1;
    frames.push({ note: 'heap_up', vars: { a: h[up], b: h[i] }, a: [...h], look: [up, i], swaps });
    i = up;
  }
  return { a: h, swaps };
}

export function heapPop(a: number[], kind: HeapKind, frames: HeapFrame[] = []): { a: number[]; top: number | null; swaps: number } {
  if (!a.length) return { a: [], top: null, swaps: 0 };
  const above = (x: number, y: number) => (kind === 'min' ? x < y : x > y);
  const top = a[0];
  const h = a.length > 1 ? [a[a.length - 1], ...a.slice(1, -1)] : [];
  let swaps = 0;
  frames.push({ note: 'heap_take', vars: { a: top, b: h[0] ?? '' }, a: [...h], look: h.length ? [0] : [], swaps });
  let i = 0;
  while (2 * i + 1 < h.length) {
    let c = 2 * i + 1;
    if (c + 1 < h.length && above(h[c + 1], h[c])) c += 1;
    if (!above(h[c], h[i])) { frames.push({ note: 'heap_stay', vars: { a: h[i], b: h[c] }, a: [...h], look: [i, c], swaps }); break; }
    [h[i], h[c]] = [h[c], h[i]];
    swaps += 1;
    frames.push({ note: 'heap_down', vars: { a: h[c], b: h[i] }, a: [...h], look: [c, i], swaps });
    i = c;
  }
  return { a: h, top, swaps };
}

export const heapBuild = (keys: number[], kind: HeapKind, frames?: HeapFrame[]) => keys.reduce<number[]>((h, k) => heapPush(h, k, kind, frames).a, []);
export const isHeap = (a: number[], kind: HeapKind) => a.every((x, i) => i === 0 || (kind === 'min' ? a[(i - 1) >> 1] <= x : a[(i - 1) >> 1] >= x));

/** Comparisons in each pass, then the total: the working for "how many comparisons". */
export function passSteps(r: SortRun): WorkStep[] {
  return [
    ...r.passes.map((c, i) => ({ what: 'pass_n', n: i + 1, value: c })),
    { what: 'comparisons', formula: r.passes.join(' + '), value: r.comparisons },
  ];
}
