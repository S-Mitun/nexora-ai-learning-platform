/** The map as a drawing (React Flow 13). It shows the editor's graph and reports clicks, drags and new links back;
 *  the graph itself always belongs to the editor. The list view next to it offers everything without a mouse. */
import { useCallback, useEffect, useMemo } from 'react';
import { useTranslation } from 'react-i18next';
import {
  Background, Handle, MarkerType, Panel, Position, ReactFlow, ReactFlowProvider, useNodesState, useReactFlow,
  type Connection, type Edge, type Node, type NodeProps,
} from '@xyflow/react';
import '@xyflow/react/dist/style.css';
import { ChevronRight, Maximize, Minus, Plus } from 'lucide-react';
import { IconButton } from '../../components/ui/primitives';
import { cn } from '../../lib/cn';
import { NODE_WIDTH, TREE_KINDS } from './graph';
import { EDGE_STYLE } from './exporters';
import type { MapGraph, MapNode } from './types';

type IdeaNode = Node<{ node: MapNode; hidden: number; closed: boolean; hint: string }, 'idea'>;

const LOOK: Record<MapNode['type'], string> = {
  subject: 'border-nexora-primary bg-nexora-primary text-white',
  unit: 'border-nexora-primary bg-nexora-surface-highlight text-nexora-text-main',
  topic: 'border-nexora-primary bg-white text-nexora-text-main',
  concept: 'border-nexora-text-secondary bg-nexora-surface-subtle text-nexora-text-main',
  paper: 'border-nexora-success bg-nexora-success-bg text-nexora-text-main',
  own: 'border-nexora-warning bg-nexora-warning-bg text-nexora-text-main',
};

function Idea({ data, selected, isConnectable }: NodeProps<IdeaNode>) {
  return (
    <div style={{ width: NODE_WIDTH }} title={data.hint}
         className={cn('rounded-xl border-[1.5px] px-2 py-2 text-center text-[13px] leading-[18px] shadow-card', LOOK[data.node.type],
           selected && 'ring-2 ring-nexora-focus ring-offset-2')}>
      <Handle type="target" position={Position.Left} isConnectable={isConnectable} />
      <span className="line-clamp-4 break-words">{data.node.label}</span>
      {data.closed && data.hidden > 0 && (
        <span className="mt-1 inline-flex items-center rounded-full bg-white/80 px-1.5 text-[11px] text-nexora-text-secondary">
          <ChevronRight className="h-3 w-3" aria-hidden />{data.hidden}
        </span>
      )}
      <Handle type="source" position={Position.Right} isConnectable={isConnectable} />
    </div>
  );
}

const NODE_TYPES = { idea: Idea };

interface Props {
  graph: MapGraph;
  hidden: ReadonlySet<string>;
  closed: ReadonlyMap<string, number>;
  selected: string | null;
  label: string;
  onSelect: (id: string | null) => void;
  onMove: (id: string, x: number, y: number) => void;
  onConnect: (source: string, target: string) => void;
  onToggle: (id: string) => void;
}

function Canvas({ graph, hidden, closed, selected, label, onSelect, onMove, onConnect, onToggle }: Props) {
  const { t } = useTranslation();
  const flow = useReactFlow();
  const [nodes, setNodes, onNodesChange] = useNodesState<IdeaNode>([]);

  useEffect(() => {
    setNodes((old) => {
      const before = new Map(old.map((n) => [n.id, n]));
      return graph.nodes.filter((n) => !hidden.has(n.id)).map((n) => ({
        ...before.get(n.id), id: n.id, type: 'idea' as const, position: { x: n.x ?? 0, y: n.y ?? 0 }, selected: n.id === selected,
        ariaLabel: `${n.label}. ${t(`maps.type_${n.type}`)}`,
        data: { node: n, hidden: closed.get(n.id) ?? 0, closed: closed.has(n.id), hint: t(`maps.origin_${n.origin}`) },
      }));
    });
  }, [graph, hidden, closed, selected, setNodes, t]);

  const edges = useMemo<Edge[]>(() => graph.edges.filter((e) => !hidden.has(e.source) && !hidden.has(e.target)).map((e) => {
    const style = EDGE_STYLE[e.kind];
    const branch = TREE_KINDS.has(e.kind); // branches run from the parent to the child, so the map reads left to right
    return {
      id: e.id, source: branch ? e.target : e.source, target: branch ? e.source : e.target, focusable: false, selectable: false,
      label: e.kind === 'part_of' ? undefined : t(`maps.kind_${e.kind}`),
      labelStyle: { fontSize: 11, fill: style.colour }, labelBgStyle: { fill: '#FFFFFF', fillOpacity: 0.85 },
      style: { stroke: style.colour, strokeWidth: e.kind === 'prerequisite' ? 2 : 1.5, strokeDasharray: style.dash },
      ...(e.kind === 'prerequisite' ? { markerEnd: { type: MarkerType.ArrowClosed, color: style.colour } } : {}),
    };
  }), [graph.edges, hidden, t]);

  const connect = useCallback((c: Connection) => onConnect(c.source, c.target), [onConnect]);
  const moved = (n: { id: string; position: { x: number; y: number } }) => {
    const [x, y] = [Math.round(n.position.x), Math.round(n.position.y)];
    const before = graph.nodes.find((g) => g.id === n.id);
    if (before && (before.x !== x || before.y !== y)) onMove(n.id, x, y);
  };
  const still = typeof window.matchMedia === 'function' && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  const move = { duration: still ? 0 : 200 };

  return (
    <ReactFlow<IdeaNode> nodes={nodes} edges={edges} nodeTypes={NODE_TYPES} onNodesChange={onNodesChange}
      onNodeClick={(_, n) => onSelect(n.id)} onNodeDoubleClick={(_, n) => onToggle(n.id)} onPaneClick={() => onSelect(null)}
      onNodeDragStop={(_, n) => moved(n)}
      onKeyUp={(e) => { // moved with the arrow keys: keep the new place, as after a drag
        const n = e.key.startsWith('Arrow') && selected ? flow.getNode(selected) : undefined;
        if (n) moved(n);
      }}
      onSelectionChange={({ nodes: picked }) => { if (picked.length === 1 && picked[0].id !== selected) onSelect(picked[0].id); }}
      onConnect={connect} deleteKeyCode={null} fitView minZoom={0.1} maxZoom={2} forceColorMode="light" aria-label={label}
      ariaLabelConfig={{ 'node.a11yDescription.default': t('maps.key_help'), 'node.a11yDescription.keyboardDisabled': t('maps.key_help') }}>
      <Background gap={24} color="#D7E5F5" />
      <Panel position="bottom-left" className="flex gap-1">
        <IconButton variant="secondary" label={t('maps.zoom_in')} onClick={() => void flow.zoomIn(move)}><Plus className="h-4 w-4" aria-hidden /></IconButton>
        <IconButton variant="secondary" label={t('maps.zoom_out')} onClick={() => void flow.zoomOut(move)}><Minus className="h-4 w-4" aria-hidden /></IconButton>
        <IconButton variant="secondary" label={t('maps.fit')} onClick={() => void flow.fitView(move)}><Maximize className="h-4 w-4" aria-hidden /></IconButton>
      </Panel>
    </ReactFlow>
  );
}

export default function MapCanvas(props: Props) {
  return (
    <div className="h-[60vh] min-h-[22rem] overflow-hidden rounded-xl border border-nexora-border bg-white" data-testid="map-canvas">
      <ReactFlowProvider><Canvas {...props} /></ReactFlowProvider>
    </div>
  );
}
