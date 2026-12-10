import { type FocusEvent, useMemo } from 'react'
import {
  Background,
  Controls,
  type Edge,
  Handle,
  MarkerType,
  MiniMap,
  type Node,
  type NodeProps,
  Panel as FlowPanel,
  Position,
  ReactFlow,
  useReactFlow
} from '@xyflow/react'
import '@xyflow/react/dist/style.css'
import { Bug, Goal, type LucideIcon, Lightbulb, ListTree } from 'lucide-react'
import type { EdgeRel, NodeKind, ScanDetail, ScanNode, Severity } from '@shared/api'
import { NodeStateBadge, SEVERITIES, SeverityBadge, useNodeTitle } from '@renderer/components/page'
import { useI18n } from '@renderer/i18n'
import { layoutGraph } from '@renderer/lib/graph-layout'
import { cn } from '@renderer/lib/utils'

export const KIND_ICON: Record<NodeKind, LucideIcon> = {
  goal: Goal,
  intent: Lightbulb,
  fact: ListTree,
  finding: Bug
}

export const KIND_COLOR: Record<NodeKind, string> = {
  goal: '#0ea5e9',
  intent: '#8b5cf6',
  fact: '#14b8a6',
  finding: '#e11d48'
}

const REL_COLOR: Record<EdgeRel, string> = {
  spawns: '#8b5cf6',
  derived_from: '#f59e0b',
  yields: '#14b8a6',
  proves: '#e11d48'
}

const RELS: EdgeRel[] = ['spawns', 'derived_from', 'yields', 'proves']
const KINDS: NodeKind[] = ['goal', 'intent', 'fact', 'finding']

interface CardData extends Record<string, unknown> {
  node: ScanNode
  title: string
}

type CardNode = Node<CardData, 'scan'>

const nodeTypes = { scan: NodeCard }

export function ScanGraph({
  detail,
  selectedId,
  onSelect
}: {
  detail: ScanDetail
  selectedId: number | null
  onSelect: (id: number) => void
}) {
  const { t } = useI18n()
  const title = useNodeTitle()

  const laidOut = useMemo<CardNode[]>(() => {
    const at = layoutGraph(
      detail.nodes.map((n) => n.id),
      detail.edges
    )
    return detail.nodes.map((node) => ({
      id: String(node.id),
      type: 'scan',
      position: at.get(node.id) ?? { x: 0, y: 0 },
      data: { node, title: title(node) }
    }))
  }, [detail, title])

  const nodes = useMemo(
    () => laidOut.map((n) => (n.data.node.id === selectedId ? { ...n, selected: true } : n)),
    [laidOut, selectedId]
  )

  const edges = useMemo<Edge[]>(() => {
    const running = new Set(detail.nodes.filter((n) => n.state === 'running').map((n) => n.id))
    return detail.edges.map((e) => ({
      id: `${e.srcId}-${e.rel}-${e.dstId}`,
      source: String(e.srcId),
      target: String(e.dstId),
      type: 'default',
      animated: running.has(e.dstId),
      style: { stroke: REL_COLOR[e.rel], strokeWidth: 1.5 },
      markerEnd: { type: MarkerType.ArrowClosed, color: REL_COLOR[e.rel] }
    }))
  }, [detail])

  return (
    <div className="h-[calc(100vh-20rem)] min-h-[32rem] w-full" data-testid="scan-graph">
      <ReactFlow
        nodes={nodes}
        edges={edges}
        nodeTypes={nodeTypes}
        onNodeClick={(_, n) => onSelect(Number(n.id))}
        nodesDraggable={false}
        nodesConnectable={false}
        nodesFocusable={false}
        edgesFocusable={false}
        elementsSelectable={false}
        fitView
        fitViewOptions={{ padding: 0.15, minZoom: 0.8, maxZoom: 1 }}
        minZoom={0.2}
        proOptions={{ hideAttribution: true }}
      >
        <Background gap={20} size={1} />
        <Controls showInteractive={false} />
        <MiniMap pannable zoomable nodeColor={(n) => KIND_COLOR[(n.data as CardData).node.kind]} nodeBorderRadius={6} />
        <FlowPanel position="top-left">
          <Legend
            title={t.scans.legend}
            kinds={KINDS.map((k) => ({ label: t.nodeKind[k], color: KIND_COLOR[k] }))}
            rels={RELS.map((r) => ({ label: t.scans.rel[r], color: REL_COLOR[r] }))}
          />
        </FlowPanel>
      </ReactFlow>
    </div>
  )
}

function NodeCard({ data, selected, positionAbsoluteX, positionAbsoluteY, width, height }: NodeProps<CardNode>) {
  const { t } = useI18n()
  const flow = useReactFlow()
  const { node, title } = data
  const reveal = (event: FocusEvent<HTMLButtonElement>) => {
    if (!event.currentTarget.matches(':focus-visible')) return
    const container = event.currentTarget.closest('.react-flow')
    if (container) {
      container.scrollTop = 0
      container.scrollLeft = 0
    }
    void flow.setCenter(positionAbsoluteX + (width ?? 0) / 2, positionAbsoluteY + (height ?? 0) / 2, {
      zoom: flow.getZoom()
    })
  }
  const Icon = KIND_ICON[node.kind]
  return (
    <>
      <Handle type="target" position={Position.Left} className="!opacity-0" isConnectable={false} />
      <button
        type="button"
        onFocus={reveal}
        aria-label={t.scans.nodeLabel(t.nodeKind[node.kind], title)}
        className={cn(
          'flex h-32 w-60 cursor-pointer flex-col gap-2 overflow-hidden rounded-lg border bg-card p-3 text-left text-card-foreground shadow-sm transition-shadow hover:shadow-md',
          'focus-visible:ring-ring focus-visible:outline-none focus-visible:ring-2',
          node.state === 'running' && 'ring-info/60 ring-2',
          selected && 'ring-2 ring-primary'
        )}
        style={{ borderLeft: `4px solid ${KIND_COLOR[node.kind]}` }}
      >
        <span className="flex items-center gap-1.5 text-muted-foreground text-xs">
          <Icon className="size-3.5" style={{ color: KIND_COLOR[node.kind] }} />
          {t.nodeKind[node.kind]}
          <span className="ml-auto tabular-nums">{t.scans.nodeId(node.id)}</span>
        </span>
        <span className="line-clamp-2 font-medium text-sm leading-snug" title={title}>
          {title}
        </span>
        <span className="mt-auto">
          <NodeBadge node={node} />
        </span>
      </button>
      <Handle type="source" position={Position.Right} className="!opacity-0" isConnectable={false} />
    </>
  )
}

export function NodeBadge({ node }: { node: ScanNode }) {
  const severity = node.payload.severity
  if (node.kind === 'finding' && typeof severity === 'string' && isSeverity(severity)) {
    return <SeverityBadge severity={severity} />
  }
  return <NodeStateBadge node={node} />
}

const isSeverity = (s: string): s is Severity => (SEVERITIES as string[]).includes(s)

function Legend({
  title,
  kinds,
  rels
}: {
  title: string
  kinds: { label: string; color: string }[]
  rels: { label: string; color: string }[]
}) {
  return (
    <div className="rounded-md border bg-card/95 px-3 py-2 text-xs shadow-sm">
      <div className="mb-1 font-medium">{title}</div>
      <div className="flex flex-col gap-1">
        {kinds.map((k) => (
          <span key={k.label} className="flex items-center gap-2">
            <span className="size-2.5 rounded-sm" style={{ background: k.color }} />
            {k.label}
          </span>
        ))}
        {rels.map((r) => (
          <span key={r.label} className="flex items-center gap-2">
            <span className="h-0.5 w-3" style={{ background: r.color }} />
            {r.label}
          </span>
        ))}
      </div>
    </div>
  )
}
