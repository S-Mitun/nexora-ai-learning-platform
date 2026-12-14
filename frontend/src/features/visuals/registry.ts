/**
 * Every visual of the Explore tab (18R): its subject area, what it shows (visuals.v.<id> in the string file), the
 * examples it can run, and the words in a topic's name that make it a match.
 *
 * Explore explains with step, play and pause. Anything the student changes and measures belongs to the Experiment tab,
 * and one simulation is never in both: sorting, searching, search trees, heaps, k-means, regression and free filters on
 * a drawing are labs, so they are not here.
 */
import type { ComponentType } from 'react';
import { ExprError, names } from '../labs/engine/expr';
import { AREAS, areaFrames, readCurve, SLOPES, tangent } from './engine/calculus';
import { clusters } from './engine/cluster';
import { column, DATA, type DataName } from './engine/data';
import { descent, SURFACES } from './engine/descent';
import { dp, DP_EXAMPLES, type DpExample } from './engine/dp';
import type { Frame } from './engine/frames';
import { bfs, cheapest, dfs, GRAPHS } from './engine/graph';
import { HASH_EXAMPLES, hashTable, type HashExample } from './engine/hash';
import { MATRICES, matrix } from './engine/linear';
import { autoencoder, network } from './engine/nn';
import { pca } from './engine/pca';
import { recursion, RECURSIONS, type RecursionExample } from './engine/recursion';
import { bell, sampling } from './engine/stats';
import { GraphView, HashView, TableView, TreeView } from './views/algorithms';
import { ClusterView, PcaView } from './views/data';
import { AreaView, BellView, DescentView, MatrixView, SampleView, TangentView } from './views/maths';
import { NetView } from './views/networks';

export const DISCIPLINES = ['cs', 'maths', 'data', 'ai'] as const;
export type Discipline = (typeof DISCIPLINES)[number];
type AnyView = ComponentType<{ state: never; label: string }>;

export interface Visual {
  id: string;
  discipline: Discipline;
  /** Examples to choose from; their names are visuals.ex.<name> unless `names` gives them as they are. */
  examples: string[];
  names?: Record<string, string>;
  frames?: (example: string, formula?: string) => Frame[];
  View?: AnyView;
  /** Formulas shown at Advanced. */
  formal: string[];
  /** The student may type a formula of their own in x. */
  formula?: boolean;
  data?: (example: string) => DataName;
  /** Needs the trained network from the server. */
  model?: 'cnn';
  /** Shows a neural network of ours, so "no AI here" would be wrong. */
  network?: boolean;
  words: RegExp;
}

const view = (v: unknown) => v as AnyView;
/** The example name that carries the student's own formula. */
export const OWN = 'own';
const FLOWERS = { 0: 'Iris setosa', 1: 'Iris versicolor', 2: 'Iris virginica' };
const SAMPLES: Record<string, [DataName, string]> = { petal_length: ['iris', 'petal_length'], proline: ['wine', 'proline'], alcohol: ['wine', 'alcohol'] };

export const VISUALS: Visual[] = [
  { id: 'bfs', discipline: 'cs', examples: Object.keys(GRAPHS), frames: (e) => bfs(GRAPHS[e]), View: view(GraphView), formal: ['O(V + E)'],
    words: /\b(bfs|breadth[ -]first|graph (search|traversal)s?|traversal of graphs?|uninformed search|level order)\b/i },
  { id: 'dfs', discipline: 'cs', examples: Object.keys(GRAPHS), frames: (e) => dfs(GRAPHS[e]), View: view(GraphView), formal: ['O(V + E)'],
    words: /\b(dfs|depth[ -]first|graph (search|traversal)s?|traversal of graphs?|uninformed search|backtracking|topological)\b/i },
  { id: 'dijkstra', discipline: 'cs', examples: Object.keys(GRAPHS), frames: (e) => cheapest(GRAPHS[e], false), View: view(GraphView), formal: ['d(v) = min(d(v), d(u) + w(u, v))', 'O((V + E) log V)'],
    words: /\b(dijkstra|shortest paths?|link state|uniform cost|ospf|greedy (algorithm|method|technique)s?)/i },
  { id: 'astar', discipline: 'cs', examples: Object.keys(GRAPHS), frames: (e) => cheapest(GRAPHS[e], true), View: view(GraphView), formal: ['f(n) = g(n) + h(n)', 'h(n) ≤ h^{*}(n)'],
    words: /(\ba\s?\*|\ba[ -]star\b|\b(heuristic|informed) search|\bbest[ -]first|\bheuristic functions?)/i },
  { id: 'recursion', discipline: 'cs', examples: RECURSIONS, frames: (e) => recursion(e as RecursionExample), View: view(TreeView), formal: ['T(n) = T(n - 1) + T(n - 2) + O(1)', 'T(n) = T(n / 2) + O(1) = O(log n)'],
    words: /\b(recursi(on|ve)|recurrences?|divide and conquer|call stack|memoi[sz]ation|fibonacci|factorial)/i },
  { id: 'dp', discipline: 'cs', examples: [...DP_EXAMPLES], frames: (e) => dp(e as DpExample), View: view(TableView), formal: ['O(n × m)'],
    words: /\b(dynamic programming|knapsack|longest common|edit distance|levenshtein|sequence alignment|memoi[sz]ation|optimal substructure)/i },
  { id: 'hash', discipline: 'cs', examples: [...HASH_EXAMPLES], frames: (e) => hashTable(e as HashExample), View: view(HashView), formal: ['h(k) = k mod m', 'α = n / m'],
    words: /\b(hash(ing| tables?| functions?| maps?)?|collision resolution|open addressing|chaining|dictionar(y|ies))\b/i },
  { id: 'derivative', discipline: 'maths', examples: Object.keys(SLOPES), names: Object.fromEntries(Object.entries(SLOPES).map(([k, v]) => [k, v.f])), formula: true,
    frames: (e, f) => tangent(e === OWN && f ? { f, range: [-5, 5] } : SLOPES[e] ?? SLOPES.square), View: view(TangentView), formal: ["f'(x) = lim_{h → 0} (f(x + h) - f(x)) / h"],
    words: /\b(derivatives?|differentia(tion|bility|l calculus)|tangents? (and|to)|rate of change|slope of|limits? and (derivatives?|continuity)|applications? of derivatives?)/i },
  { id: 'integral', discipline: 'maths', examples: Object.keys(AREAS), names: Object.fromEntries(Object.entries(AREAS).map(([k, v]) => [k, v.f])), formula: true,
    frames: (e, f) => areaFrames(e === OWN && f ? { f, range: [0, 4] } : AREAS[e] ?? AREAS.square), View: view(AreaView), formal: ['∫_{a}^{b} f(x) dx = lim_{n → ∞} Σ f(x_{i}) Δx', 'Δx = (b - a) / n'],
    words: /\b(integra(l|ls|tion|l calculus)|area under|riemann|trapezoidal|numerical integration)\b/i },
  { id: 'matrix', discipline: 'maths', examples: Object.keys(MATRICES), frames: (e) => matrix(MATRICES[e] ?? MATRICES.turn), View: view(MatrixView), formal: ['A v = x a_{1} + y a_{2}', 'A v = λ v', 'det A = a d - b c'],
    words: /\b(matri(x|ces)|linear (transformations?|maps?|algebra)|eigen ?(values?|vectors?)|determinants?|2d transformations?|geometric(al)? transformations?)/i },
  { id: 'normal', discipline: 'maths', examples: ['bell'], frames: () => bell(), View: view(BellView), formal: ['f(x) = e^{-(x - μ)^{2} / (2σ^{2})} / (σ√(2π))'],
    words: /\b(normal (distribution|curve)|gaussian|z[ -]scores?|standard deviation|continuous (probability )?distributions?)\b/i },
  { id: 'sampling', discipline: 'data', examples: Object.keys(SAMPLES), frames: (e) => sampling(column(DATA[SAMPLES[e][0]], SAMPLES[e][1])), View: view(SampleView), formal: ['SE = σ / √n'],
    data: (e) => SAMPLES[e][0], words: /\b(central limit|sampling( distributions?| methods?| techniques?)?|standard error|estimation|confidence intervals?|hypothesis test(s|ing)?)\b/i },
  { id: 'pca', discipline: 'data', examples: ['iris', 'wine'], frames: (e) => pca(e as DataName), View: view(PcaView), formal: ['C = X^{T}X / n', 'C v = λ v'], data: (e) => e as DataName,
    words: /\b(pca|principal components?|dimensionality reduction|feature (extraction|reduction)|eigen ?vectors?)/i },
  { id: 'clusters', discipline: 'data', examples: ['iris', 'wine'], frames: (e) => clusters(e as DataName), View: view(ClusterView), formal: ['d(A, B) = √(2 |A| |B| / (|A| + |B|)) × |a - b|'], data: (e) => e as DataName,
    words: /\b(hierarchical clustering|agglomerative|dendrograms?|cluster(ing| analysis)|unsupervised learning)\b/i },
  { id: 'descent', discipline: 'ai', examples: Object.keys(SURFACES), frames: (e) => descent(SURFACES[e] ?? SURFACES.bowl), View: view(DescentView), formal: ['x_{k+1} = x_{k} - η ∇f(x_{k})'],
    words: /\b(gradient (descent|based)|optimi[sz]ation|optimi[sz]ers?|learning rate|loss functions?|steepest descent|training (of )?(neural|deep))/i },
  { id: 'network', discipline: 'ai', network: true, examples: ['0', '1', '2'], names: FLOWERS, frames: (e) => network(Number(e)), View: view(NetView), formal: ['a = tanh(W x + b)', 'p_{i} = e^{z_{i}} / Σ e^{z_{j}}', 'L = -log p_{y}'], data: () => 'iris',
    words: /\b(neural networks?|perceptrons?|multi ?-?layer|feed ?-?forward|back ?-?propagation|activation functions?|deep learning|softmax)/i },
  { id: 'autoencoder', discipline: 'ai', network: true, examples: ['0', '1', '2'], names: FLOWERS, frames: (e) => autoencoder(Number(e)), View: view(NetView), formal: ['c = tanh(W x + b)', 'x̂ = V c + d', 'L = |x - x̂|^{2} / n'], data: () => 'iris',
    words: /\b(auto ?-?encoders?|representation learning|latent|encoder[ -]decoder|dimensionality reduction)/i },
  { id: 'cnn', discipline: 'ai', network: true, examples: [], model: 'cnn', formal: ['y(r, c) = Σ_{i} Σ_{j} w(i, j) x(r + i, c + j) + b', 'p_{i} = e^{z_{i}} / Σ e^{z_{j}}'],
    words: /\b(cnns?|convolution(al|s)?|pooling|feature maps?|image (classification|recognition)|computer vision|deep learning)\b/i },
];

export const findVisual = (id: string | null) => VISUALS.find((v) => v.id === id);

/** Visuals whose words are in a topic's name, best known first. */
export const visualsFor = (title: string): Visual[] => VISUALS.filter((v) => v.words.test(title));

/** Why a formula of the student cannot be drawn, or null. */
export function checkFormula(v: Visual, text: string): 'formula_empty' | 'formula_bad' | 'formula_gap' | null {
  if (!text.trim()) return 'formula_empty';
  try { if ([...names(readCurve(text))].some((n) => n !== 'x')) return 'formula_bad'; } catch (err) { if (err instanceof ExprError) return 'formula_bad'; throw err; }
  return v.frames!(OWN, text).length ? null : 'formula_gap';
}
