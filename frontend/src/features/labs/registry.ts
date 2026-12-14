/**
 * Every ready lab (17R): its discipline, its code (loaded when opened) and the words that tie it to syllabus topics.
 * 18R Explore adds its own registry; a simulation lives in one of them only, never in both.
 */
import { lazy, type ComponentType, type LazyExoticComponent } from 'react';
import type { Discipline } from './engine/model';
import { MODEL_LABS } from './engine/modelLabs';
import type { LabProps } from './ui/LabFrame';

export interface LabEntry {
  id: string;
  discipline: Discipline;
  /** Phrases of a topic title this lab belongs to: English whole words, Tamil and Telugu parts of words. */
  topics: string[];
  notTopics?: string[];
  Component: LazyExoticComponent<ComponentType<LabProps & { id: string }>>;
}

const model = lazy(() => import('./labs/ModelLabView').then((m) => ({ default: m.ModelLabView })));
type Own = ComponentType<LabProps & { id: string }>;
const own = (load: () => Promise<Own>) => lazy(() => load().then((c) => ({ default: c })));
const cs = (pick: 'SortingLab' | 'SearchingLab' | 'BstLab' | 'HeapLab') => own(() => import('./labs/CsLabs').then((m) => m[pick] as Own));
const data = (pick: 'RegressionLab' | 'KmeansLab' | 'PcaLab') => own(() => import('./labs/DataLabs').then((m) => m[pick] as Own));
const chem = (pick: 'BalanceLab' | 'MoleculeLab') => own(() => import('./labs/ChemLabs').then((m) => m[pick] as Own));
const grid = (pick: 'ConvolutionLab' | 'LogicLab') => own(() => import('./labs/GridLabs').then((m) => m[pick] as Own));

const subnet = own(() => import('./labs/SubnetLab').then((m) => m.SubnetLab as Own));

const MODEL_TOPICS: Record<string, { topics: string[]; not?: string[] }> = {
  projectile: { topics: ['projectile', 'projectiles', 'motion in a plane', 'motion in two dimensions', 'two dimensional motion', 'trajectory', 'எறிபொருள்', 'எறிபொருளின்', 'ప్రక్షేపక', 'ప్రక్షిప్త'] },
  pendulum: { topics: ['pendulum', 'simple harmonic motion', 'shm', 'oscillations', 'oscillatory motion', 'periodic motion', 'ஊசல்', 'அலைவுகள்', 'సరళ హరాత్మక', 'లోలకం', 'డోలనాలు'] },
  lens: { topics: ['lens', 'lenses', 'ray optics', 'geometrical optics', 'refraction of light', 'refraction by spherical', 'image formation by', 'optical instruments', 'லென்ஸ்', 'லென்சு', 'ஒளிவிலகல்', 'కటక', 'వక్రీభవన'] },
  circuit: { topics: ["ohm's law", 'ohms law', 'electric circuit', 'electric circuits', 'dc circuits', 'series and parallel', 'kirchhoff', "kirchhoff's", 'kirchhoffs', 'current electricity', 'combination of resistors', 'resistors', 'மின்னோட்ட', 'மின்சுற்று', 'విద్యుత్ వలయ', 'విద్యుత్ ప్రవాహ'] },
  titration: { topics: ['titration', 'titrations', 'acids and bases', 'acids, bases', 'acids bases', 'ph scale', 'buffer solution', 'buffer solutions', 'neutralisation', 'neutralization', 'ionic equilibrium', 'henderson', 'தரம்பார்த்தல்', 'அமிலங்கள்', 'அமிலம்', 'అంశమాపన', 'ఆమ్లాలు', 'ఆమ్ల క్షార'] },
  kinetics: { topics: ['chemical kinetics', 'reaction kinetics', 'rate of reaction', 'rate of a reaction', 'rates of reaction', 'reaction rate', 'reaction rates', 'first order reaction', 'first order reactions', 'order of reaction', 'arrhenius', 'வேதிவினை வேக', 'வினைவேக', 'రసాయన గతి'] },
  functions: { topics: ['relations and functions', 'quadratic', 'polynomial', 'polynomials', 'graphs of functions', 'functions and graphs', 'functions and their graphs', 'transformations of graphs', 'trigonometric functions', 'exponential and logarithmic', 'limits and continuity', 'application of derivatives', 'applications of derivatives', 'இருபடி', 'பல்லுறுப்பு', 'உறவுகளும் சார்புகளும்', 'ప్రమేయాలు', 'బహుపదులు', 'వర్గ సమీకరణ'] },
  probability: { topics: ['probability', 'binomial distribution', 'bernoulli', 'random variable', 'random variables', 'நிகழ்தகவு', 'సంభావ్యత'] },
  rc: { topics: ['rc circuit', 'rc circuits', 'r-c circuit', 'rl and rc', 'capacitor', 'capacitors', 'capacitance', 'time constant', 'transient response', 'transient analysis', 'மின்தேக்கி', 'కెపాసిటర్', 'కెపాసిటెన్స్'] },
};

export const LABS: LabEntry[] = [
  ...MODEL_LABS.map((l) => ({ id: l.id, discipline: l.discipline, topics: MODEL_TOPICS[l.id].topics, notTopics: MODEL_TOPICS[l.id].not, Component: model })),
  { id: 'balance', discipline: 'chemistry', Component: chem('BalanceLab'), topics: ['chemical equation', 'chemical equations', 'balanced chemical', 'balancing chemical', 'balancing of chemical', 'stoichiometry', 'chemical reactions and equations', 'வேதிச்சமன்பாடு', 'வேதிச் சமன்பாடு', 'వேதிவினைகளும்', 'రసాయన సమీకరణ'] },
  { id: 'molecule', discipline: 'chemistry', Component: chem('MoleculeLab'), topics: ['organic chemistry', 'organic compounds', 'hydrocarbon', 'hydrocarbons', 'functional groups', 'carbon and its compounds', 'carbon compounds', 'alkanes', 'alkenes', 'alcohols', 'isomerism', 'molecular structure', 'molar mass', 'mole concept', 'கரிம வேதியியல்', 'கார்பனும் அதன்', 'ஹைட்ரோகார்பன்', 'కర్బన రసాయన', 'కార్బన్ మరియు దాని', 'హైడ్రోకార్బన్'] },
  { id: 'sorting', discipline: 'cs', Component: cs('SortingLab'), topics: ['sorting', 'bubble sort', 'selection sort', 'insertion sort', 'merge sort', 'quick sort', 'quicksort', 'heap sort', 'வரிசைப்படுத்த', 'క్రమబద్ధీకరణ', 'సార్టింగ్'] },
  { id: 'searching', discipline: 'cs', Component: cs('SearchingLab'), topics: ['linear search', 'binary search', 'searching', 'sequential search', 'search algorithms', 'இருமத் தேடல்', 'సెర్చింగ్', 'శోధన పద్ధతు'], notTopics: ['binary search tree', 'binary search trees'] },
  { id: 'bst', discipline: 'cs', Component: cs('BstLab'), topics: ['binary search tree', 'binary search trees', 'bst', 'binary tree', 'binary trees', 'tree traversal', 'tree traversals', 'search trees', 'avl', 'இருமத் தேடல் மரம்', 'இரும மரம்', 'బైనరీ ట్రీ', 'బైనరీ సెర్చ్ ట్రీ'] },
  { id: 'heap', discipline: 'cs', Component: cs('HeapLab'), topics: ['heap', 'heaps', 'heap sort', 'binary heap', 'priority queue', 'priority queues', 'హీప్'], notTopics: ['heap memory', 'heap allocation', 'stack and heap'] },
  { id: 'subnet', discipline: 'cs', Component: subnet, topics: ['subnetting', 'subnet', 'subnets', 'subnet mask', 'subnet masks', 'vlsm', 'cidr', 'classless inter-domain routing', 'ip addressing', 'ipv4 addressing', 'ipv4 and ipv6 addressing', 'ipv4 address', 'ipv4 addresses', 'ip address planning', 'சப்நெட்', 'சப்னெட்', 'సబ్‌నెట్', 'సబ్నెట్'], notTopics: ['ipv6 subnetting', 'ipv6 subnets'] },
  { id: 'regression', discipline: 'data', Component: data('RegressionLab'), topics: ['linear regression', 'regression', 'least squares', 'least square', 'curve fitting', 'best fit', 'correlation and regression', 'ஒட்டுறவும்', 'தொடர்புப் போக்கு', 'ప్రతిగమన', 'రిగ్రెషన్'], notTopics: ['logistic regression'] },
  { id: 'kmeans', discipline: 'data', Component: data('KmeansLab'), topics: ['k-means', 'k means', 'kmeans', 'clustering', 'cluster analysis', 'క్లస్టరింగ్'] },
  { id: 'pca', discipline: 'data', Component: data('PcaLab'), topics: ['principal component', 'principal components', 'pca', 'dimensionality reduction', 'feature extraction'] },
  { id: 'convolution', discipline: 'ai', Component: grid('ConvolutionLab'), topics: ['convolutional', 'convolutional neural', 'cnn', 'cnns', 'convolution layer', 'convolution operation', 'spatial filtering', 'edge detection', 'feature maps', 'pooling'] },
  { id: 'logic', discipline: 'engineering', Component: grid('LogicLab'), topics: ['logic gates', 'logic gate', 'boolean', 'boolean algebra', 'truth table', 'truth tables', 'combinational logic', 'combinational circuits', 'karnaugh', 'k-map', 'de morgan', "de morgan's", 'half adder', 'full adder', 'digital logic', 'தர்க்க வாயில்', 'லாஜிக் கேட்', 'తార్కిక ద్వార', 'లాజిక్ గేట్', 'బూలియన్'] },
];

export const DISCIPLINES: Discipline[] = ['physics', 'chemistry', 'maths', 'cs', 'data', 'ai', 'engineering'];
export const labEntry = (id: string | undefined) => LABS.find((l) => l.id === id);

const english = (p: string) => /^[\x20-\x7e]+$/.test(p);
const plain = (s: string) => s.toLowerCase().replace(/[’‘]/g, "'").replace(/[–—]/g, '-').replace(/\s+/g, ' ');
const has = (title: string, phrase: string) => (english(phrase)
  ? new RegExp(`(^|[^a-z0-9])${phrase.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}($|[^a-z0-9])`).test(title)
  : title.includes(phrase));

/** The labs that belong to these topic titles, each with the titles it matched. Nothing is guessed: no match, no lab. */
export function labsForTopics(titles: string[]): { lab: LabEntry; titles: string[] }[] {
  return LABS.map((lab) => ({
    lab,
    titles: titles.filter((title) => {
      let rest = plain(title);
      for (const n of lab.notTopics ?? []) rest = rest.split(n).join(' ');
      return lab.topics.some((p) => has(rest, p));
    }),
  })).filter((x) => x.titles.length > 0);
}
