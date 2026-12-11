import { type ReactNode, useCallback, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { useVirtualizer } from '@tanstack/react-virtual'
import {
  Bot,
  Brain,
  ChevronDown,
  ChevronRight,
  CircleCheck,
  CircleDashed,
  CircleX,
  LoaderCircle,
  SendHorizontal,
  Square,
  User,
  Workflow,
  Wrench
} from 'lucide-react'
import {
  type AgentActivity,
  type AgentToolCall,
  type ChatEntry,
  MAX_MESSAGE_LENGTH,
  type PageParams,
  type ScanDetail,
  type ScanNode
} from '@shared/api'
import { FullOutputButton, summarize, ToolCallSheet } from '@renderer/components/node-sheet'
import { ErrorText, useNodeTitle } from '@renderer/components/page'
import { ScrollArea } from '@renderer/components/ui/scroll-area'
import { Button } from '@renderer/components/ui/button'
import { Textarea } from '@renderer/components/ui/textarea'
import { Tooltip, TooltipContent, TooltipTrigger } from '@renderer/components/ui/tooltip'
import { type RowMeasure, VirtualList } from '@renderer/components/virtual-list'
import { useI18n } from '@renderer/i18n'
import { type CursorList, staticList, useCursorList, usePolling } from '@renderer/lib/hooks'
import { server } from '@renderer/lib/server'
import { cn } from '@renderer/lib/utils'

const POLL_MS = 1500
const NEAR_TOP = 4
const STICK_PX = 48
const UP_KEYS = new Set(['ArrowUp', 'PageUp', 'Home'])
const CHAT_EVENTS = ['scan.updated', 'scan.message'] as const
const ATTEMPT_TOOLS = new Set([
  'curl',
  'crawl',
  'paths',
  'linkfinder',
  'insert_assets',
  'nmap',
  'sslscan',
  'playwright',
  'nc',
  'dig',
  'whois',
  'jq',
  'read_output',
  'grep_output'
])

type Selected = { kind: 'planner' } | { kind: 'worker'; nodeId: number }

export function AgentsView({
  detail,
  agents,
  active
}: {
  detail: ScanDetail
  agents: AgentActivity[]
  active: boolean
}) {
  const [selected, setSelected] = useState<Selected>({ kind: 'planner' })
  const [callId, setCallId] = useState<number | null>(null)
  const title = useNodeTitle()
  const { t } = useI18n()
  const intents = useMemo(
    () =>
      detail.nodes
        .filter((n) => n.kind === 'intent')
        .toSorted((a, b) => Number(b.state === 'running') - Number(a.state === 'running') || b.id - a.id),
    [detail.nodes]
  )
  const liveOf = (nodeId: number | null) =>
    agents.find((a) => a.nodeId === nodeId && (nodeId !== null || a.agent === 'planner'))
  const node = selected.kind === 'worker' ? intents.find((n) => n.id === selected.nodeId) : undefined
  const name = node ? title(node) : t.scans.agentName.planner
  const nodeId = selected.kind === 'worker' ? selected.nodeId : null
  return (
    <div className="grid min-h-[24rem] min-w-0 flex-1 grid-cols-[17rem_minmax(0,1fr)] grid-rows-[minmax(0,1fr)] gap-4">
      <AgentList intents={intents} selected={selected} onSelect={setSelected} liveOf={liveOf} planner={liveOf(null)} />
      <ChatPane
        key={nodeId ?? 'planner'}
        scanId={detail.scan.id}
        nodeId={nodeId}
        name={name}
        node={node}
        live={liveOf(nodeId)}
        active={active}
        onOpenCall={setCallId}
      />
      <ToolCallSheet
        detail={detail}
        callId={callId}
        onSelect={(id) => {
          setCallId(null)
          setSelected({ kind: 'worker', nodeId: id })
        }}
        onClose={() => setCallId(null)}
      />
    </div>
  )
}

function AgentList({
  intents,
  selected,
  onSelect,
  liveOf,
  planner
}: {
  intents: ScanNode[]
  selected: Selected
  onSelect: (s: Selected) => void
  liveOf: (nodeId: number | null) => AgentActivity | undefined
  planner: AgentActivity | undefined
}) {
  const { t } = useI18n()
  const title = useNodeTitle()
  const list = useMemo(() => staticList(intents), [intents])
  return (
    <section className="flex min-h-0 min-w-0 flex-col overflow-hidden rounded-xl border bg-card">
      <div className="border-b px-4 py-3 text-sm font-medium">{t.scans.agentList}</div>
      <div className="flex min-h-0 flex-1 flex-col gap-3 p-2">
        <div>
          <GroupLabel icon={<Workflow className="size-3.5" />} text={t.scans.agentName.planner} />
          <AgentButton
            active={selected.kind === 'planner'}
            onClick={() => onSelect({ kind: 'planner' })}
            label={t.scans.agentName.planner}
            icon={<Workflow className="size-4 shrink-0 text-muted-foreground" />}
            live={planner !== undefined && planner.phase !== 'idle'}
          />
        </div>
        <div className="flex min-h-0 flex-1 flex-col">
          <GroupLabel icon={<Bot className="size-3.5" />} text={t.scans.workers} />
          <VirtualList
            list={list}
            empty={t.scans.noNodes}
            getKey={(n) => n.id}
            gap={2}
            estimate={36}
            maxHeight="100%"
            className="min-h-0 flex-1"
            renderItem={(n, measure) => (
              <li key={n.id} {...measure}>
                <AgentButton
                  active={selected.kind === 'worker' && selected.nodeId === n.id}
                  onClick={() => onSelect({ kind: 'worker', nodeId: n.id })}
                  label={title(n)}
                  icon={<StateIcon node={n} />}
                  number={n.id}
                  live={(liveOf(n.id)?.phase ?? 'idle') !== 'idle'}
                />
              </li>
            )}
          />
        </div>
      </div>
    </section>
  )
}

function GroupLabel({ icon, text }: { icon: ReactNode; text: string }) {
  return (
    <div className="flex items-center gap-1.5 px-2 pb-1 text-xs text-muted-foreground">
      {icon}
      {text}
    </div>
  )
}

function AgentButton({
  active,
  onClick,
  label,
  icon,
  number,
  live
}: {
  active: boolean
  onClick: () => void
  label: string
  icon: ReactNode
  number?: number
  live: boolean
}) {
  const { t } = useI18n()
  return (
    <button
      type="button"
      onClick={onClick}
      aria-current={active ? 'true' : undefined}
      className={cn(
        'flex w-full min-w-0 items-center gap-2 rounded-md px-2 py-1.5 text-left text-sm hover:bg-muted/60',
        active && 'bg-muted font-medium'
      )}
    >
      {icon}
      {number !== undefined && (
        <span className="shrink-0 rounded bg-muted px-1 font-mono text-[10px] text-muted-foreground">#{number}</span>
      )}
      <span className="min-w-0 flex-1 truncate" title={label}>
        {label}
      </span>
      {live && <span className="shrink-0 rounded bg-info/10 px-1.5 py-0.5 text-[10px] text-info">{t.scans.live}</span>}
    </button>
  )
}

function StateIcon({ node }: { node: ScanNode }) {
  if (node.state === 'running') return <LoaderCircle className="size-4 shrink-0 animate-spin text-info" />
  if (node.state === 'done') return <CircleCheck className="size-4 shrink-0 text-success" />
  if (node.state === 'blocked') return <CircleX className="size-4 shrink-0 text-destructive" />
  return <CircleDashed className="size-4 shrink-0 text-muted-foreground" />
}

function entryKey(entry: ChatEntry): string {
  return `${entry.kind}-${entry.id}`
}

function ChatPane({
  scanId,
  nodeId,
  name,
  node,
  live,
  active,
  onOpenCall
}: {
  scanId: number
  nodeId: number | null
  name: string
  node: ScanNode | undefined
  live: AgentActivity | undefined
  active: boolean
  onOpenCall: (id: number) => void
}) {
  const load = useCallback(
    (params: PageParams) => server.call('scan.chat', { ...params, scanId, nodeId }),
    [scanId, nodeId]
  )
  const list = useCursorList<ChatEntry>(load, CHAT_EVENTS)
  usePolling(list.reload, active, POLL_MS)
  const working = live !== undefined && live.phase !== 'idle'
  const cancellable = active && node !== undefined && (node.state === 'open' || node.state === 'running')
  const cancel = node && cancellable ? () => server.call('scan.cancelIntent', { scanId, nodeId: node.id }) : undefined
  return (
    <section className="flex min-h-0 min-w-0 flex-col overflow-hidden rounded-xl border bg-card">
      <div className="flex min-w-0 items-center gap-2 border-b px-4 py-3">
        {node ? <StateIcon node={node} /> : <Workflow className="size-4 shrink-0 text-muted-foreground" />}
        <h3 className="min-w-0 flex-1 truncate text-sm font-medium" title={name}>
          {name}
        </h3>
      </div>
      <ChatLog list={list} live={working ? live : undefined} onOpenCall={onOpenCall} />
      <Composer scanId={scanId} nodeId={nodeId} name={name} active={active} onSent={list.reload} onCancel={cancel} />
    </section>
  )
}

function ChatLog({
  list,
  live,
  onOpenCall
}: {
  list: CursorList<ChatEntry>
  live: AgentActivity | undefined
  onOpenCall: (id: number) => void
}) {
  const { t } = useI18n()
  const items = useMemo(() => list.items.toReversed(), [list.items])
  const viewport = useRef<HTMLDivElement>(null)
  const stick = useRef(true)
  const lastTop = useRef(0)
  const anchor = useRef<{ key: string; offset: number } | null>(null)
  const virtualizer = useVirtualizer({
    count: items.length,
    getScrollElement: () => viewport.current,
    estimateSize: () => 72,
    overscan: 6,
    getItemKey: (index) => {
      const item = items[index]
      return item === undefined ? index : entryKey(item)
    }
  })
  const rows = virtualizer.getVirtualItems()
  const size = virtualizer.getTotalSize()
  const top = rows[0]?.start ?? 0
  const bottom = Math.max(0, size - (rows.at(-1)?.end ?? 0))
  const starts = virtualizer.measurementsCache
  const liveText = live ? `${live.phase}:${live.tool ?? ''}:${live.thinking.length}:${live.text.length}` : ''

  useLayoutEffect(() => {
    const el = viewport.current
    if (!el) return
    if (stick.current) {
      el.scrollTop = el.scrollHeight
      return
    }
    const held = anchor.current
    if (held === null) return
    const index = items.findIndex((item) => entryKey(item) === held.key)
    const start = starts[index]?.start
    if (index >= 0 && start !== undefined) el.scrollTop = start - held.offset
  }, [items, starts, size, liveText])

  const { hasMore, loading, loadMore, page } = list
  const onScroll = () => {
    const el = viewport.current
    if (!el) return
    const gap = el.scrollHeight - el.scrollTop - el.clientHeight
    if (el.scrollTop < lastTop.current && gap > 1) stick.current = false
    else if (gap < STICK_PX) stick.current = true
    lastTop.current = el.scrollTop
    const visible = virtualizer.getVirtualItems().find((row) => row.end > el.scrollTop)
    const shown = visible === undefined ? undefined : items[visible.index]
    anchor.current =
      visible === undefined || shown === undefined
        ? null
        : { key: entryKey(shown), offset: visible.start - el.scrollTop }
    const firstIndex = virtualizer.getVirtualItems()[0]?.index ?? 0
    if (hasMore && !loading && page !== null && firstIndex < NEAR_TOP) loadMore()
  }

  return (
    <ScrollArea
      viewportRef={viewport}
      className="min-h-0 flex-1"
      onScrollCapture={onScroll}
      onWheelCapture={(e) => {
        const el = viewport.current
        if (!el) return
        if (e.deltaY < 0) stick.current = false
        else if (el.scrollHeight - el.scrollTop - el.clientHeight - e.deltaY < STICK_PX) stick.current = true
      }}
      onKeyDownCapture={(e) => {
        if (UP_KEYS.has(e.key)) stick.current = false
      }}
    >
      <ErrorText error={list.error} />
      {hasMore && (
        <p className="flex items-center justify-center gap-2 py-2 text-xs text-muted-foreground">
          <LoaderCircle className="size-3.5 animate-spin" />
          {t.scans.loadingOlder}
        </p>
      )}
      {page !== null && items.length === 0 && !live && (
        <p className="p-6 text-center text-sm text-muted-foreground">{t.scans.chatEmpty}</p>
      )}
      <ol className="flex flex-col gap-3 px-4" style={{ paddingTop: top + 16, paddingBottom: bottom + 16 }}>
        {rows.map((row) => {
          const entry = items[row.index]
          if (entry === undefined) return null
          const measure: RowMeasure = { ref: virtualizer.measureElement, 'data-index': row.index }
          return <ChatItem key={entryKey(entry)} entry={entry} measure={measure} onOpenCall={onOpenCall} />
        })}
      </ol>
      {live && <LiveBubble live={live} />}
    </ScrollArea>
  )
}

function ChatItem({
  entry,
  measure,
  onOpenCall
}: {
  entry: ChatEntry
  measure: RowMeasure
  onOpenCall: (id: number) => void
}) {
  const { t, time, locale } = useI18n()
  if (entry.kind === 'owner') {
    return (
      <li {...measure} className="flex justify-end gap-2">
        <div className="flex max-w-[80%] flex-col items-end gap-1">
          <p className="whitespace-pre-wrap break-words rounded-2xl bg-primary px-4 py-2 text-sm text-primary-foreground">
            {entry.text}
          </p>
          <span className="text-[11px] text-muted-foreground tabular-nums">
            {time(entry.at)} {entry.delivered ? t.scans.messageDelivered : t.scans.messagePending}
          </span>
        </div>
        <span className="flex size-7 shrink-0 items-center justify-center rounded-full bg-muted">
          <User className="size-4" />
        </span>
      </li>
    )
  }
  if (entry.kind === 'tool') return <ToolResult entry={entry} measure={measure} onOpenCall={onOpenCall} />
  const calls = entry.toolCalls.filter((c) => !ATTEMPT_TOOLS.has(c.name))
  const number = (n: number) => n.toLocaleString(locale)
  return (
    <li {...measure} className="flex min-w-0 flex-col gap-1">
      {entry.thinking.trim() !== '' && <Thinking text={entry.thinking} streaming={false} />}
      {entry.text.trim() !== '' && (
        <p className="whitespace-pre-wrap break-words rounded-xl bg-muted/60 px-4 py-2 text-sm">{entry.text}</p>
      )}
      {calls.map((call, i) => (
        <ToolCallRow key={`${call.name}-${i}`} call={call} />
      ))}
      <span className="px-1 text-[11px] text-muted-foreground tabular-nums">
        {time(entry.at)} {entry.model} {t.scans.tokenSplit(number(entry.inputTokens), number(entry.outputTokens))}
      </span>
    </li>
  )
}

function Expandable({ head, body, footer }: { head: ReactNode; body: () => ReactNode; footer?: ReactNode }) {
  const [open, setOpen] = useState(false)
  return (
    <div className="min-w-0 text-xs">
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        aria-expanded={open}
        className="flex w-full min-w-0 items-center gap-2 rounded px-1 py-1 text-left hover:bg-muted/50"
      >
        {open ? (
          <ChevronDown className="size-3 shrink-0 text-muted-foreground" />
        ) : (
          <ChevronRight className="size-3 shrink-0 text-muted-foreground" />
        )}
        {head}
      </button>
      {open && (
        <pre className="ml-5 max-h-72 overflow-auto whitespace-pre-wrap break-all rounded bg-muted/50 p-2 font-mono text-[11px] leading-relaxed">
          {body()}
        </pre>
      )}
      {open && footer && <div className="mt-1.5 ml-5">{footer}</div>}
    </div>
  )
}

function ToolCallRow({ call }: { call: AgentToolCall }) {
  return (
    <Expandable
      head={
        <>
          <Wrench className="size-3.5 shrink-0 text-muted-foreground" />
          <span className="shrink-0 font-medium text-info">{call.name}</span>
          <span className="min-w-0 flex-1 truncate font-mono text-muted-foreground">{oneLine(call.args)}</span>
        </>
      }
      body={() => pretty(call.args)}
    />
  )
}

function ToolResult({
  entry,
  measure,
  onOpenCall
}: {
  entry: Extract<ChatEntry, { kind: 'tool' }>
  measure: RowMeasure
  onOpenCall: (id: number) => void
}) {
  const { t } = useI18n()
  const failed = entry.error !== null
  return (
    <li {...measure} className="min-w-0">
      <Expandable
        head={
          <>
            <Wrench className={cn('size-3.5 shrink-0', failed ? 'text-destructive' : 'text-success')} />
            <span className="shrink-0 font-medium text-info">{entry.tool}</span>
            <span className="min-w-0 flex-1 truncate font-mono text-muted-foreground">{summarize(entry.request)}</span>
            <span className={cn('shrink-0 tabular-nums', failed ? 'text-destructive' : 'text-muted-foreground')}>
              {failed ? t.scans.toolFailed : t.scans.duration(entry.durationMs)}
            </span>
          </>
        }
        body={() =>
          [
            `${t.scans.request}\n${JSON.stringify(entry.request, null, 2)}`,
            failed ? `${t.scans.error}\n${entry.error}` : '',
            entry.preview !== '' ? `${t.scans.output}\n${entry.preview}` : ''
          ]
            .filter(Boolean)
            .join('\n\n')
        }
        footer={entry.outputCut && <FullOutputButton onClick={() => onOpenCall(entry.id)} />}
      />
    </li>
  )
}

function Thinking({ text, streaming }: { text: string; streaming: boolean }) {
  const { t } = useI18n()
  const [open, setOpen] = useState(streaming)
  return (
    <div className="min-w-0 text-xs">
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        aria-expanded={open}
        className="flex items-center gap-1.5 rounded px-1 py-1 text-muted-foreground hover:bg-muted/50"
      >
        {streaming ? <LoaderCircle className="size-3.5 animate-spin text-info" /> : <Brain className="size-3.5" />}
        <span className={cn(streaming && 'text-info')}>{streaming ? t.scans.thinkingNow : t.scans.thoughts}</span>
        {open ? <ChevronDown className="size-3" /> : <ChevronRight className="size-3" />}
      </button>
      {open && (
        <p className="ml-2.5 whitespace-pre-wrap break-words border-l-2 py-1 pl-3 leading-relaxed text-muted-foreground">
          {text}
        </p>
      )}
    </div>
  )
}

function LiveBubble({ live }: { live: AgentActivity }) {
  const { t } = useI18n()
  const tool = live.phase === 'tool' ? live.tool : null
  const thinking = live.thinking.trim() !== ''
  const text = live.text.trim() !== ''
  return (
    <div className="mx-4 mb-4 flex min-w-0 flex-col gap-1 rounded-xl border border-dashed px-4 py-2 text-sm">
      {thinking && <Thinking text={live.thinking} streaming={!text && tool === null} />}
      {text && <p className="whitespace-pre-wrap break-words">{live.text}</p>}
      {tool !== null ? (
        <span className="flex min-w-0 items-center gap-2 text-xs">
          <LoaderCircle className="size-3.5 shrink-0 animate-spin text-info" />
          <span className="shrink-0 text-info">{t.scans.toolRunning}</span>
          <span className="shrink-0 font-medium text-info">{tool}</span>
          <span className="min-w-0 truncate font-mono text-muted-foreground">{live.detail}</span>
        </span>
      ) : (
        !thinking &&
        !text && (
          <span className="flex items-center gap-2 text-xs text-info">
            <LoaderCircle className="size-3.5 animate-spin" />
            {t.scans.agentPhase[live.phase]}
          </span>
        )
      )}
    </div>
  )
}

function Composer({
  scanId,
  nodeId,
  name,
  active,
  onSent,
  onCancel
}: {
  scanId: number
  nodeId: number | null
  name: string
  active: boolean
  onSent: () => Promise<void>
  onCancel: (() => Promise<unknown>) | undefined
}) {
  const { t } = useI18n()
  const [text, setText] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<unknown>(null)
  const trimmed = text.trim()
  const stopMode = onCancel !== undefined && trimmed === ''
  const stop = async () => {
    if (!onCancel || busy) return
    setBusy(true)
    setError(null)
    try {
      await onCancel()
    } catch (err) {
      setError(err)
    } finally {
      setBusy(false)
    }
  }
  const send = async () => {
    if (!trimmed || busy || !active) return
    setBusy(true)
    setError(null)
    setText('')
    try {
      await server.call('scan.message', { scanId, nodeId, text: trimmed })
      await onSent()
    } catch (err) {
      setText((now) => (now === '' ? trimmed : now))
      setError(err)
    } finally {
      setBusy(false)
    }
  }
  return (
    <form
      className="flex flex-col gap-1 border-t p-3"
      onSubmit={(e) => {
        e.preventDefault()
        void send()
      }}
    >
      <div className="flex items-end gap-2">
        <Textarea
          aria-label={t.scans.chatTo(name)}
          placeholder={
            active ? (nodeId === null ? t.scans.plannerPlaceholder : t.scans.workerPlaceholder) : t.scans.chatInactive
          }
          disabled={!active}
          value={text}
          maxLength={MAX_MESSAGE_LENGTH}
          rows={1}
          className="max-h-32 min-h-9 resize-none"
          onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
              e.preventDefault()
              void send()
            }
          }}
        />
        <Tooltip>
          <TooltipTrigger asChild>
            <span className="inline-flex">
              {stopMode ? (
                <Button
                  type="button"
                  size="icon"
                  variant="destructive"
                  aria-label={t.scans.cancelIntent}
                  disabled={busy}
                  onClick={() => void stop()}
                >
                  {busy ? <LoaderCircle className="animate-spin" /> : <Square className="fill-current" />}
                </Button>
              ) : (
                <Button
                  type="submit"
                  size="icon"
                  aria-label={t.scans.sendMessage}
                  disabled={busy || !trimmed || !active}
                >
                  <SendHorizontal />
                </Button>
              )}
            </span>
          </TooltipTrigger>
          <TooltipContent>{stopMode ? t.scans.cancelIntent : t.scans.sendMessage}</TooltipContent>
        </Tooltip>
      </div>
      <ErrorText error={error} />
    </form>
  )
}

function oneLine(args: string): string {
  try {
    const value = JSON.parse(args) as unknown
    if (typeof value === 'object' && value !== null) {
      return Object.entries(value as Record<string, unknown>)
        .map(([k, v]) => `${k}=${typeof v === 'string' ? v : JSON.stringify(v)}`)
        .join(' ')
    }
  } catch {
    return args
  }
  return args
}

function pretty(args: string): string {
  try {
    return JSON.stringify(JSON.parse(args), null, 2)
  } catch {
    return args
  }
}
