import { type ReactNode, useCallback, useState } from 'react'
import { ScrollText, Wrench } from 'lucide-react'
import {
  MAX_PAGE_SIZE,
  type AgentMessage,
  type AppMessage,
  type EdgeRel,
  type OutputLine,
  type PageParams,
  type ScanAttempt,
  type ScanDetail,
  type ScanNode
} from '@shared/api'
import { isAppMessage } from '@shared/i18n/messages'
import { ErrorText, ToneBadge, useNodeTitle } from '@renderer/components/page'
import { KIND_COLOR, KIND_ICON, NodeBadge } from '@renderer/components/scan-graph'
import { Badge } from '@renderer/components/ui/badge'
import { Button } from '@renderer/components/ui/button'
import { Separator } from '@renderer/components/ui/separator'
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from '@renderer/components/ui/sheet'
import { type RowMeasure, VirtualList } from '@renderer/components/virtual-list'
import { useI18n } from '@renderer/i18n'
import { useCursorList, usePolling, useQuery } from '@renderer/lib/hooks'
import { server } from '@renderer/lib/server'

const ATTEMPT_POLL_MS = 2000

export function NodeSheet({
  detail,
  active,
  nodeId,
  onSelect,
  onClose
}: {
  detail: ScanDetail
  active: boolean
  nodeId: number | null
  onSelect: (id: number) => void
  onClose: () => void
}) {
  const node = detail.nodes.find((n) => n.id === nodeId) ?? null
  const [callId, setCallId] = useState<number | null>(null)
  return (
    <>
      <Sheet open={node !== null} onOpenChange={(open) => !open && onClose()}>
        <SheetContent className="w-full overflow-y-auto sm:max-w-xl">
          {node && (
            <NodeBody
              key={node.id}
              detail={detail}
              active={active}
              node={node}
              onSelect={onSelect}
              onOpenCall={setCallId}
            />
          )}
        </SheetContent>
      </Sheet>
      <ToolCallSheet
        detail={detail}
        callId={callId}
        onSelect={(id) => {
          setCallId(null)
          onSelect(id)
        }}
        onClose={() => setCallId(null)}
      />
    </>
  )
}

function NodeBody({
  detail,
  active,
  node,
  onSelect,
  onOpenCall
}: {
  detail: ScanDetail
  active: boolean
  node: ScanNode
  onSelect: (id: number) => void
  onOpenCall: (id: number) => void
}) {
  const { t, time, say } = useI18n()
  const title = useNodeTitle()
  const Icon = KIND_ICON[node.kind]
  const byId = new Map(detail.nodes.map((n) => [n.id, n]))
  const from = detail.edges.filter((e) => e.dstId === node.id).map((e) => ({ rel: e.rel, node: byId.get(e.srcId) }))
  const to = detail.edges.filter((e) => e.srcId === node.id).map((e) => ({ rel: e.rel, node: byId.get(e.dstId) }))
  const outcomeText = describeOutcome(node.payload.outcome, say)

  return (
    <>
      <SheetHeader className="border-b">
        <div className="flex items-center gap-2 text-muted-foreground text-xs">
          <Icon className="size-4" style={{ color: KIND_COLOR[node.kind] }} />
          {t.nodeKind[node.kind]}
          <span className="tabular-nums">{t.scans.nodeId(node.id)}</span>
          <NodeBadge node={node} />
          {node.kind === 'intent' &&
            typeof node.payload.priority === 'string' &&
            node.payload.priority !== 'normal' && (
              <ToneBadge tone={node.payload.priority === 'high' ? 'warning' : 'muted'}>
                {t.scans.priority} {t.scans.priorityValue[node.payload.priority] ?? node.payload.priority}
              </ToneBadge>
            )}
        </div>
        <SheetTitle className="pr-6 text-base leading-snug">{title(node)}</SheetTitle>
        <SheetDescription>
          {t.scans.time} {time(node.createdAt)}
        </SheetDescription>
      </SheetHeader>
      <div className="flex flex-col gap-5 px-4 pb-6">
        {node.detail.trim() !== '' && typeof node.payload.verifies !== 'number' && (
          <Section title={t.scans.nodeDescription}>
            <p className="whitespace-pre-wrap break-words text-sm">{node.detail}</p>
          </Section>
        )}
        {outcomeText !== '' && (
          <Section title={t.scans.outcome}>
            <p className="whitespace-pre-wrap break-words text-sm">{outcomeText}</p>
          </Section>
        )}
        <Links title={t.scans.from} links={from} onSelect={onSelect} />
        <Links title={t.scans.leadsTo} links={to} onSelect={onSelect} />
        {node.kind === 'intent' && (
          <>
            <Separator />
            <Attempts
              scanId={detail.scan.id}
              nodeId={node.id}
              active={active && node.state === 'running'}
              onOpenCall={onOpenCall}
            />
            <Transcript
              title={t.scans.transcript}
              scanId={detail.scan.id}
              nodeId={node.id}
              active={active && node.state === 'running'}
            />
          </>
        )}
        {node.kind === 'goal' && (
          <>
            <Separator />
            <Transcript title={t.scans.plannerTranscript} scanId={detail.scan.id} nodeId={null} active={active} />
          </>
        )}
      </div>
    </>
  )
}

function Transcript({
  title,
  scanId,
  nodeId,
  active
}: {
  title: string
  scanId: number
  nodeId: number | null
  active: boolean
}) {
  const { t } = useI18n()
  const load = useCallback(
    (params: PageParams) => server.call('scan.messages', { ...params, scanId, nodeId }),
    [scanId, nodeId]
  )
  const messages = useCursorList<AgentMessage>(load, 'scan.updated')
  usePolling(messages.reload, active, ATTEMPT_POLL_MS)
  return (
    <Section title={title}>
      <VirtualList
        list={messages}
        empty={t.scans.noMessages}
        getKey={(m) => m.id}
        renderItem={(m, measure) => <MessageItem key={m.id} message={m} measure={measure} />}
      />
    </Section>
  )
}

function MessageItem({ message, measure }: { message: AgentMessage; measure: RowMeasure }) {
  const { t, time, locale } = useI18n()
  const number = (n: number) => n.toLocaleString(locale)
  const names = message.toolCalls.map((c) => c.name).join(', ')
  return (
    <li className="rounded-md border" {...measure}>
      <details>
        <summary className="flex cursor-pointer items-center gap-2 px-3 py-2 text-sm">
          <span className="min-w-0 flex-1 truncate text-xs">
            {message.text.trim() !== '' ? message.text : names ? t.scans.calls(names) : message.stopReason}
          </span>
          <span className="shrink-0 text-muted-foreground text-xs tabular-nums">
            {t.scans.tokenSplit(number(message.inputTokens + message.cacheReadTokens), number(message.outputTokens))}
          </span>
        </summary>
        <div className="flex flex-col gap-2 border-t px-3 py-2">
          <span className="text-muted-foreground text-xs">
            {time(message.createdAt)} {message.model}
          </span>
          {message.text.trim() !== '' && <p className="whitespace-pre-wrap break-words text-sm">{message.text}</p>}
          {message.toolCalls.map((call, i) => (
            <Code key={`${call.name}-${i}`} label={call.name} text={pretty(call.args)} />
          ))}
        </div>
      </details>
    </li>
  )
}

function pretty(args: string): string {
  try {
    return JSON.stringify(JSON.parse(args), null, 2)
  } catch {
    return args
  }
}

export function ToolCallSheet({
  detail,
  callId,
  onSelect,
  onClose
}: {
  detail: ScanDetail
  callId: number | null
  onSelect: (id: number) => void
  onClose: () => void
}) {
  return (
    <Sheet open={callId !== null} onOpenChange={(open) => !open && onClose()}>
      <SheetContent className="w-full overflow-y-auto sm:max-w-xl">
        {callId !== null && <ToolCallBody key={callId} detail={detail} callId={callId} onSelect={onSelect} />}
      </SheetContent>
    </Sheet>
  )
}

function ToolCallBody({
  detail,
  callId,
  onSelect
}: {
  detail: ScanDetail
  callId: number
  onSelect: (id: number) => void
}) {
  const { t, time } = useI18n()
  const title = useNodeTitle()
  const scanId = detail.scan.id
  const load = useCallback(() => server.call('scan.toolCall', { scanId, callId }), [scanId, callId])
  const { data: call, error } = useQuery(load)
  const node = call?.nodeId == null ? undefined : detail.nodes.find((n) => n.id === call.nodeId)
  return (
    <>
      <SheetHeader className="border-b">
        <div className="flex items-center gap-2 text-muted-foreground text-xs">
          <Wrench className="size-4" />
          {t.scans.attempts}
          {call && <CallResult failed={call.error !== null} />}
        </div>
        <SheetTitle className="break-all pr-6 font-mono text-base leading-snug">
          {call ? summarize(call.request) : ''}
        </SheetTitle>
        <SheetDescription>
          {call && (
            <>
              <Badge variant="secondary" className="mr-2 font-mono">
                {call.tool}
              </Badge>
              {time(call.createdAt)}, {t.scans.duration(call.durationMs)}
            </>
          )}
        </SheetDescription>
      </SheetHeader>
      <div className="flex flex-col gap-5 px-4 pb-6">
        <ErrorText error={error} />
        {call && (
          <>
            <Code label={t.scans.request} text={JSON.stringify(call.request, null, 2)} />
            {call.error !== null && <Code label={t.scans.error} text={call.error} tone="danger" />}
            {call.error === null && <OutputView scanId={scanId} callId={call.id} />}
          </>
        )}
        {node && (
          <Section title={t.scans.check}>
            <button
              type="button"
              onClick={() => onSelect(node.id)}
              className="flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-left text-sm hover:bg-accent"
            >
              <Badge variant="outline">{t.nodeKind[node.kind]}</Badge>
              <span className="min-w-0 flex-1 truncate">{title(node)}</span>
              <NodeBadge node={node} />
            </button>
          </Section>
        )}
      </div>
    </>
  )
}

export function CallResult({ failed }: { failed: boolean }) {
  const { t } = useI18n()
  return failed ? (
    <ToneBadge tone="danger">{t.scans.toolFailed}</ToneBadge>
  ) : (
    <ToneBadge tone="success">{t.scans.callOk}</ToneBadge>
  )
}

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="flex flex-col gap-1.5">
      <h3 className="font-medium text-muted-foreground text-xs uppercase tracking-wide">{title}</h3>
      {children}
    </section>
  )
}

function Links({
  title,
  links,
  onSelect
}: {
  title: string
  links: { rel: EdgeRel; node: ScanNode | undefined }[]
  onSelect: (id: number) => void
}) {
  const { t } = useI18n()
  const label = useNodeTitle()
  const shown = links.filter((l): l is { rel: EdgeRel; node: ScanNode } => l.node !== undefined)
  if (shown.length === 0) return null
  return (
    <Section title={title}>
      <ul className="flex flex-col gap-1">
        {shown.map(({ rel, node }) => (
          <li key={`${rel}-${node.id}`}>
            <button
              type="button"
              onClick={() => onSelect(node.id)}
              className="flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-left text-sm hover:bg-accent"
            >
              <Badge variant="outline">{t.scans.rel[rel]}</Badge>
              <span className="min-w-0 flex-1 truncate">{label(node)}</span>
              <NodeBadge node={node} />
            </button>
          </li>
        ))}
      </ul>
    </Section>
  )
}

function Attempts({
  scanId,
  nodeId,
  active,
  onOpenCall
}: {
  scanId: number
  nodeId: number
  active: boolean
  onOpenCall: (id: number) => void
}) {
  const { t } = useI18n()
  const load = useCallback(
    (params: PageParams) => server.call('scan.attempts', { ...params, scanId, nodeId }),
    [scanId, nodeId]
  )
  const attempts = useCursorList<ScanAttempt>(load, 'scan.updated')
  usePolling(attempts.reload, active, ATTEMPT_POLL_MS)
  return (
    <Section title={t.scans.attempts}>
      <VirtualList
        list={attempts}
        empty={t.scans.noAttempts}
        getKey={(a) => a.id}
        renderItem={(a, measure) => <AttemptItem key={a.id} attempt={a} measure={measure} onOpenCall={onOpenCall} />}
      />
    </Section>
  )
}

function AttemptItem({
  attempt,
  measure,
  onOpenCall
}: {
  attempt: ScanAttempt
  measure: RowMeasure
  onOpenCall: (id: number) => void
}) {
  const { t, time } = useI18n()
  return (
    <li className="rounded-md border" {...measure}>
      <details>
        <summary className="flex cursor-pointer items-center gap-2 px-3 py-2 text-sm">
          <Badge variant="secondary" className="font-mono">
            {attempt.tool}
          </Badge>
          <span className="min-w-0 flex-1 truncate font-mono text-xs">{summarize(attempt.request)}</span>
          {attempt.error !== null && <span className="text-destructive text-xs">{t.scans.error}</span>}
          <span className="text-muted-foreground text-xs tabular-nums">{t.scans.duration(attempt.durationMs)}</span>
        </summary>
        <div className="flex flex-col gap-2 border-t px-3 py-2">
          <span className="text-muted-foreground text-xs">{time(attempt.createdAt)}</span>
          <Code label={t.scans.request} text={JSON.stringify(attempt.request, null, 2)} />
          {attempt.error !== null && <Code label={t.scans.error} text={attempt.error} tone="danger" />}
          {attempt.preview !== '' && <Code label={t.scans.output} text={attempt.preview} />}
          {attempt.outputCut && <FullOutputButton onClick={() => onOpenCall(attempt.id)} />}
        </div>
      </details>
    </li>
  )
}

export function FullOutputButton({ onClick }: { onClick: () => void }) {
  const { t } = useI18n()
  return (
    <Button variant="outline" size="sm" className="self-start" onClick={onClick}>
      <ScrollText />
      {t.scans.fullOutput}
    </Button>
  )
}

function OutputView({ scanId, callId }: { scanId: number; callId: number }) {
  const { t } = useI18n()
  const load = useCallback(
    (params: PageParams) => server.call('scan.toolOutput', { ...params, limit: MAX_PAGE_SIZE, scanId, callId }),
    [scanId, callId]
  )
  const lines = useCursorList<OutputLine>(load)
  return (
    <div className="flex flex-col gap-1">
      <span className="font-medium text-xs">{t.scans.output}</span>
      <VirtualList
        list={lines}
        empty={t.scans.noOutput}
        getKey={(l) => l.line}
        estimate={18}
        gap={0}
        maxHeight="65vh"
        className="rounded bg-muted"
        renderItem={(l, measure) => (
          <li key={l.line} {...measure} className="flex gap-3 px-2 font-mono text-xs leading-[18px]">
            <span className="w-10 shrink-0 select-none text-right text-muted-foreground tabular-nums">{l.line}</span>
            <span className="min-w-0 flex-1 whitespace-pre-wrap break-all">{l.text}</span>
          </li>
        )}
      />
    </div>
  )
}

export function Code({ label, text, tone }: { label: string; text: string; tone?: 'danger' }) {
  return (
    <div className="flex flex-col gap-1">
      <span className="font-medium text-xs">{label}</span>
      <pre
        className={`max-h-64 overflow-auto whitespace-pre-wrap break-all rounded bg-muted p-2 font-mono text-xs ${tone === 'danger' ? 'text-destructive' : ''}`}
      >
        {text}
      </pre>
    </div>
  )
}

export function summarize(request: unknown): string {
  if (typeof request !== 'object' || request === null) return String(request)
  const r = request as Record<string, unknown>
  const head = [r.method, r.url ?? r.host ?? r.target].filter((v) => typeof v === 'string' || typeof v === 'number')
  return head.length > 0 ? head.join(' ') : JSON.stringify(request)
}

export function describeOutcome(value: unknown, say: (m: AppMessage) => string): string {
  if (typeof value !== 'object' || value === null) return ''
  const outcome = value as { kind?: unknown; summary?: unknown; reason?: unknown }
  if (outcome.kind === 'finished' && typeof outcome.summary === 'string') return outcome.summary
  if (outcome.kind === 'stopped' && isAppMessage(outcome.reason)) return say(outcome.reason)
  return ''
}
