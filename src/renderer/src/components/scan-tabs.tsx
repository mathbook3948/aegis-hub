import { type ReactNode, useCallback, useMemo, useState } from 'react'
import { Bot, Flag, MessageSquare, Play, RotateCcw, Wrench } from 'lucide-react'
import type {
  Finding,
  Page,
  PageParams,
  ScanDetail,
  ScanNode,
  TimelineEvent,
  ToolCallPage,
  ToolCallSummary
} from '@shared/api'
import {
  ErrorText,
  FindingStatus,
  LinkRow,
  IconAction,
  RowActions,
  SelectField,
  SeverityBadge,
  useNodeTitle
} from '@renderer/components/page'
import { describeOutcome } from '@renderer/components/node-sheet'
import { KIND_COLOR, KIND_ICON, NodeBadge } from '@renderer/components/scan-graph'
import { Badge } from '@renderer/components/ui/badge'
import { TableCell, TableHead, TableRow } from '@renderer/components/ui/table'
import { TAB_HEIGHT, VirtualList, VirtualTable } from '@renderer/components/virtual-list'
import { type Locale, useI18n } from '@renderer/i18n'
import { staticList, useCursorList, usePolling, useQuery } from '@renderer/lib/hooks'
import { server } from '@renderer/lib/server'
import { parseMarkdown } from '@renderer/lib/markdown'
import { cn } from '@renderer/lib/utils'

const POLL_MS = 2000

export function ChecksTable({ detail, onSelect }: { detail: ScanDetail; onSelect: (id: number) => void }) {
  const { t, say } = useI18n()
  const title = useNodeTitle()
  const intents = useMemo(() => staticList(detail.nodes.filter((n) => n.kind === 'intent')), [detail.nodes])
  const yields = (id: number) => detail.edges.filter((e) => e.srcId === id && e.rel === 'yields').length
  return (
    <VirtualTable
      list={intents}
      colSpan={4}
      maxHeight="20rem"
      empty={t.scans.noNodes}
      getKey={(node) => node.id}
      head={
        <TableRow>
          <TableHead className="w-2/5 pl-4">{t.scans.check}</TableHead>
          <TableHead>{t.scans.state}</TableHead>
          <TableHead className="w-3/5">{t.scans.result}</TableHead>
          <TableHead className="pr-4 text-right">{t.scans.facts}</TableHead>
        </TableRow>
      }
      renderRow={(node, measure) => {
        const outcome = describeOutcome(node.payload.outcome, say)
        return (
          <LinkRow key={node.id} measure={measure} open={() => onSelect(node.id)} label={t.scans.openNode(title(node))}>
            <TableCell className="max-w-0 truncate pl-4 font-medium" title={title(node)}>
              {title(node)}
            </TableCell>
            <TableCell>
              <NodeBadge node={node} />
            </TableCell>
            <TableCell className="max-w-0 truncate text-xs text-muted-foreground" title={outcome}>
              {outcome || '-'}
            </TableCell>
            <TableCell className="pr-4 text-right text-xs tabular-nums">{yields(node.id)}</TableCell>
          </LinkRow>
        )
      }}
    />
  )
}

function useLive<T, P extends Page<T>>(load: (params: PageParams) => Promise<P>, active: boolean) {
  const list = useCursorList<T, P>(load, 'scan.updated')
  usePolling(list.reload, active, POLL_MS)
  return list
}

function eventKey(event: TimelineEvent): string {
  if (event.kind === 'scan') return `scan-${event.phase}-${event.runId}`
  return `${event.kind}-${'id' in event ? event.id : event.nodeId}-${event.at}`
}

export function Timeline({
  detail,
  active,
  onSelect
}: {
  detail: ScanDetail
  active: boolean
  onSelect: (id: number) => void
}) {
  const { t, time, locale } = useI18n()
  const title = useNodeTitle()
  const scanId = detail.scan.id
  const load = useCallback((params: PageParams) => server.call('scan.timeline', { scanId, ...params }), [scanId])
  const events = useLive<TimelineEvent, Page<TimelineEvent>>(load, active)
  const byId = new Map(detail.nodes.map((n) => [n.id, n]))
  const goal = detail.nodes.find((n) => n.kind === 'goal')

  const row = (event: TimelineEvent): { icon: ReactNode; text: ReactNode; node: ScanNode | undefined } => {
    if (event.kind === 'scan') {
      const Icon = event.phase === 'finished' ? Flag : Play
      return {
        icon: <Icon className="size-4 text-muted-foreground" />,
        text: t.scans.phase[event.phase],
        node: undefined
      }
    }
    if (event.kind === 'node') {
      const node = byId.get(event.nodeId)
      const kind = node?.kind ?? 'fact'
      const Icon = KIND_ICON[kind]
      return {
        icon: <Icon className="size-4" style={{ color: KIND_COLOR[kind] }} />,
        text: (
          <span className="flex min-w-0 items-center gap-2">
            <span className="shrink-0 text-muted-foreground">{t.nodeKind[kind]}</span>
            <span className="truncate">{node ? title(node) : `#${event.nodeId}`}</span>
            {node && <NodeBadge node={node} />}
          </span>
        ),
        node
      }
    }
    if (event.kind === 'owner') {
      const node = byId.get(event.nodeId)
      return {
        icon: <MessageSquare className="size-4 text-amber-500" />,
        text: (
          <span className="flex min-w-0 items-center gap-2">
            <Badge variant="outline">{t.scans.ownerMessage}</Badge>
            <span className="shrink-0 text-muted-foreground">{node ? title(node) : `#${event.nodeId}`}</span>
            <span className="truncate text-xs">{event.text}</span>
          </span>
        ),
        node
      }
    }
    if (event.kind === 'attempt') {
      return {
        icon: <Wrench className={cn('size-4', event.error ? 'text-destructive' : 'text-muted-foreground')} />,
        text: (
          <span className="flex min-w-0 items-center gap-2">
            <Badge variant="secondary" className="font-mono">
              {event.tool}
            </Badge>
            <span className="truncate font-mono text-xs">{event.summary}</span>
            {event.error && <span className="shrink-0 text-destructive text-xs">{t.scans.error}</span>}
            <span className="shrink-0 text-muted-foreground text-xs tabular-nums">
              {t.scans.duration(event.durationMs)}
            </span>
          </span>
        ),
        node: event.nodeId === null ? undefined : byId.get(event.nodeId)
      }
    }
    return {
      icon: <Bot className="size-4 text-muted-foreground" />,
      text: (
        <span className="flex min-w-0 items-center gap-2">
          <Badge variant="outline">{t.scans.agentName[event.agent]}</Badge>
          <span className="truncate text-xs">
            {event.text.trim() !== '' ? event.text : event.tools.length ? t.scans.calls(event.tools.join(', ')) : '-'}
          </span>
          <span className="shrink-0 text-muted-foreground text-xs tabular-nums">
            {t.scans.tokenCount(event.tokens.toLocaleString(locale))}
          </span>
        </span>
      ),
      node: event.nodeId === null ? goal : byId.get(event.nodeId)
    }
  }

  return (
    <VirtualList
      list={events}
      empty={t.scans.noTimeline}
      getKey={eventKey}
      gap={0}
      estimate={37}
      maxHeight={TAB_HEIGHT}
      className="[&_ol]:divide-y"
      renderItem={(event, measure) => {
        const { icon, text, node } = row(event)
        const body = (
          <>
            <span className="w-36 shrink-0 text-muted-foreground text-xs tabular-nums">{time(event.at)}</span>
            <span className="shrink-0">{icon}</span>
            <span className="min-w-0 flex-1 text-sm">{text}</span>
          </>
        )
        return (
          <li key={eventKey(event)} {...measure}>
            {node ? (
              <button
                type="button"
                className="flex w-full items-center gap-3 px-4 py-2 text-left hover:bg-muted/50 focus-visible:bg-muted/50 focus-visible:outline-none"
                onClick={() => onSelect(node.id)}
              >
                {body}
              </button>
            ) : (
              <div className="flex items-center gap-3 px-4 py-2">{body}</div>
            )}
          </li>
        )
      }}
    />
  )
}

export function ToolCalls({
  detail,
  active,
  onSelect
}: {
  detail: ScanDetail
  active: boolean
  onSelect: (id: number) => void
}) {
  const { t, time } = useI18n()
  const title = useNodeTitle()
  const scanId = detail.scan.id
  const [tool, setTool] = useState('all')
  const load = useCallback(
    (params: PageParams) => server.call('scan.toolCalls', { scanId, ...params, ...(tool === 'all' ? {} : { tool }) }),
    [scanId, tool]
  )
  const calls = useLive<ToolCallSummary, ToolCallPage>(load, active)
  const byId = new Map(detail.nodes.map((n) => [n.id, n]))
  const tools = calls.page?.tools ?? []

  return (
    <div>
      <div className="flex items-center gap-3 border-b p-3">
        <SelectField
          label={t.scans.toolFilter}
          value={tool}
          options={[{ value: 'all', label: t.scans.allTools }, ...tools.map((value) => ({ value, label: value }))]}
          onChange={setTool}
          className="w-40"
        />
      </div>
      <VirtualTable
        list={calls}
        colSpan={5}
        maxHeight="max(16rem, calc(100svh - 35rem))"
        empty={t.scans.noCalls}
        getKey={(call) => call.id}
        head={
          <TableRow>
            <TableHead className="pl-4">{t.scans.time}</TableHead>
            <TableHead>{t.scans.tool}</TableHead>
            <TableHead className="w-3/5">{t.scans.request}</TableHead>
            <TableHead className="hidden w-2/5 lg:table-cell">{t.scans.check}</TableHead>
            <TableHead className="pr-4 text-right">{t.scans.elapsed}</TableHead>
          </TableRow>
        }
        renderRow={(call, measure) => {
          const node = call.nodeId === null ? undefined : byId.get(call.nodeId)
          const summary = call.summary
          const cells = (
            <>
              <TableCell className="pl-4 text-xs text-muted-foreground tabular-nums">{time(call.createdAt)}</TableCell>
              <TableCell>
                <Badge variant="secondary" className="font-mono">
                  {call.tool}
                </Badge>
              </TableCell>
              <TableCell className="max-w-0 truncate font-mono text-xs" title={summary}>
                {call.error && <span className="mr-2 font-sans text-destructive">{t.scans.error}</span>}
                {summary}
              </TableCell>
              <TableCell className="hidden max-w-0 truncate text-xs lg:table-cell">
                {node ? title(node) : '-'}
              </TableCell>
              <TableCell className="pr-4 text-right text-xs text-muted-foreground tabular-nums">
                {t.scans.duration(call.durationMs)}
              </TableCell>
            </>
          )
          return node ? (
            <LinkRow key={call.id} measure={measure} open={() => onSelect(node.id)} label={t.scans.openNode(summary)}>
              {cells}
            </LinkRow>
          ) : (
            <TableRow key={call.id} {...measure}>
              {cells}
            </TableRow>
          )
        }}
      />
    </div>
  )
}

export function ScanFindings({ targetId, onSelect }: { targetId: number; onSelect: (id: number) => void }) {
  const { t, time, locale } = useI18n()
  const load = useCallback((params: PageParams) => server.call('finding.page', { targetId, ...params }), [targetId])
  const findings = useCursorList<Finding>(load, 'scan.updated')
  const [error, setError] = useState<unknown>(null)

  const retest = async (id: number) => {
    setError(null)
    try {
      await server.call('finding.verify', { findingId: id, locale })
      await findings.reload()
    } catch (e) {
      setError(e)
    }
  }

  return (
    <div>
      <ErrorText error={error} />
      <VirtualTable
        list={findings}
        colSpan={5}
        empty={t.scans.noScanFindings}
        getKey={(f) => f.id}
        head={
          <TableRow>
            <TableHead className="pl-4">{t.scans.severity}</TableHead>
            <TableHead className="w-full">{t.findings.finding}</TableHead>
            <TableHead>{t.findings.statusColumn}</TableHead>
            <TableHead className="hidden lg:table-cell">{t.findings.found}</TableHead>
            <TableHead className="pr-4 text-right">{t.common.actions}</TableHead>
          </TableRow>
        }
        renderRow={(f, measure) => (
          <LinkRow key={f.id} measure={measure} open={() => onSelect(f.id)} label={t.findings.detailsLabel(f.title)}>
            <TableCell className="pl-4">
              <SeverityBadge severity={f.severity} />
            </TableCell>
            <TableCell className="max-w-0 truncate font-medium" title={f.title}>
              {f.title}
            </TableCell>
            <TableCell>
              <FindingStatus finding={f} />
            </TableCell>
            <TableCell className="hidden text-xs text-muted-foreground tabular-nums lg:table-cell">
              {time(f.createdAt)}
            </TableCell>
            <RowActions>
              {f.state === 'confirmed' && (
                <IconAction
                  icon={RotateCcw}
                  tip={t.findings.retest}
                  label={t.findings.retestLabel(f.title)}
                  disabled={f.verification?.state === 'checking'}
                  onClick={() => void retest(f.id)}
                />
              )}
            </RowActions>
          </LinkRow>
        )}
      />
    </div>
  )
}

export function ReportView({ scanId, locale }: { scanId: number; locale: Locale }) {
  const load = useCallback(() => server.call('scan.report', { scanId, locale }), [scanId, locale])
  const report = useQuery(load, 'scan.updated')
  return (
    <div className="p-6">
      <ErrorText error={report.error} />
      {report.data && <Markdown text={report.data.markdown} />}
    </div>
  )
}

const HEADING_CLASS = ['text-xl font-semibold', 'mt-4 text-lg font-semibold', 'mt-2 text-base font-semibold']

function Markdown({ text }: { text: string }) {
  return (
    <article className="flex max-w-4xl flex-col gap-3 text-sm">
      {parseMarkdown(text).map((block, i) => {
        const key = `${block.kind}-${i}`
        if (block.kind === 'heading') {
          const className = HEADING_CLASS[Math.min(block.level, 3) - 1]
          if (block.level === 1)
            return (
              <h2 key={key} className={className}>
                {block.text}
              </h2>
            )
          if (block.level === 2)
            return (
              <h3 key={key} className={className}>
                {block.text}
              </h3>
            )
          return (
            <h4 key={key} className={className}>
              {block.text}
            </h4>
          )
        }
        if (block.kind === 'list')
          return (
            <ul key={key} className="list-disc space-y-1 pl-5">
              {block.items.map((item, j) => (
                <li key={`${key}-${j}`} className="break-words">
                  {item}
                </li>
              ))}
            </ul>
          )
        if (block.kind === 'code')
          return (
            <pre
              key={key}
              className="max-h-96 overflow-auto whitespace-pre-wrap break-all rounded bg-muted p-3 font-mono text-xs"
            >
              {block.text}
            </pre>
          )
        return (
          <p key={key} className="whitespace-pre-wrap break-words">
            {block.text}
          </p>
        )
      })}
    </article>
  )
}
