import { useCallback, useEffect, useRef, useState } from 'react'
import type { Scan, ScanDetail, ScanNode, Target } from '@shared/api'
import { server } from '../lib/server'
import { Section } from './section'
import { Button } from './ui/button'

export function Scans({ targets }: { targets: Target[] }) {
  const [targetId, setTargetId] = useState<number | null>(null)
  const [scans, setScans] = useState<Scan[]>([])
  const [selected, setSelected] = useState<number | null>(null)
  const [detail, setDetail] = useState<ScanDetail | null>(null)
  const [error, setError] = useState('')
  const [loadError, setLoadError] = useState('')
  const latest = useRef(0)
  const current = targets.find((t) => t.id === targetId) ?? targets[0]

  const load = useCallback(() => {
    const request = ++latest.current
    return fetchScans(current?.id ?? null, selected)
      .then((loaded) => {
        if (request !== latest.current) return
        setScans(loaded.list)
        setDetail(loaded.detail)
        setLoadError('')
      })
      .catch((e: Error) => {
        if (request === latest.current) setLoadError(e.message)
      })
  }, [current?.id, selected])

  useEffect(() => {
    void load()
  }, [load])

  useEffect(() => server.on('scan.updated', () => void load()), [load])

  const start = async () => {
    if (!current) return
    setError('')
    try {
      const scan = await server.call('scan.start', { targetId: current.id })
      setSelected(scan.id)
    } catch (e) {
      setError((e as Error).message)
    }
  }

  const cancel = async (scanId: number) => {
    setError('')
    try {
      await server.call('scan.cancel', { scanId })
    } catch (e) {
      setError((e as Error).message)
    }
  }

  const active = scans.find((s) => s.status === 'queued' || s.status === 'running')

  return (
    <Section title="Scans">
      {targets.length === 0 ? (
        <p className="text-sm text-muted-foreground">Add a target first.</p>
      ) : (
        <div className="flex gap-2">
          <select
            aria-label="Scan target"
            className="h-9 min-w-0 flex-1 rounded-md border border-input bg-transparent px-2 text-sm"
            value={current?.id}
            onChange={(e) => {
              setTargetId(Number(e.target.value))
              setSelected(null)
              setScans([])
              setDetail(null)
            }}
          >
            {targets.map((t) => (
              <option key={t.id} value={t.id}>
                {t.value}
              </option>
            ))}
          </select>
          {active ? (
            <Button variant="outline" onClick={() => cancel(active.id)}>
              Cancel scan
            </Button>
          ) : (
            <Button onClick={start}>Start scan</Button>
          )}
        </div>
      )}
      {(error || loadError) && <p className="mt-2 text-sm text-destructive">{error || loadError}</p>}
      {scans.length > 0 && (
        <ul className="mt-3 flex flex-wrap gap-2">
          {scans.map((s) => (
            <li key={s.id}>
              <Button
                variant={s.id === detail?.scan.id ? 'secondary' : 'ghost'}
                size="sm"
                onClick={() => setSelected(s.id)}
              >
                #{s.id} {s.status}
              </Button>
            </li>
          ))}
        </ul>
      )}
      {detail && (
        <div className="mt-3 flex justify-end">
          <Button
            variant="outline"
            size="sm"
            onClick={() => downloadReport(detail.scan.id).catch((e: Error) => setError(e.message))}
          >
            Download report
          </Button>
        </div>
      )}
      {detail && <ScanTree detail={detail} />}
    </Section>
  )
}

async function downloadReport(scanId: number): Promise<void> {
  const report = await server.call('scan.report', { scanId })
  const url = URL.createObjectURL(new Blob([report.markdown], { type: 'text/markdown' }))
  const link = document.createElement('a')
  link.href = url
  link.download = report.fileName
  link.click()
  setTimeout(() => URL.revokeObjectURL(url), 1000)
}

async function fetchScans(
  targetId: number | null,
  selected: number | null
): Promise<{ list: Scan[]; detail: ScanDetail | null }> {
  if (targetId === null) return { list: [], detail: null }
  const list = await server.call('scan.list', { targetId })
  const id = list.some((s) => s.id === selected) ? selected : list[0]?.id
  return { list, detail: id ? await server.call('scan.get', { scanId: id }) : null }
}

function ScanTree({ detail }: { detail: ScanDetail }) {
  const byId = new Map(detail.nodes.map((n) => [n.id, n]))
  const children = (id: number) => detail.edges.filter((e) => e.srcId === id).flatMap((e) => byId.get(e.dstId) ?? [])
  const goal = detail.nodes.find((n) => n.kind === 'goal')
  return (
    <div className="mt-3 text-sm">
      {detail.scan.error && <p className="mb-2 text-xs text-destructive">{detail.scan.error}</p>}
      {goal && (
        <>
          <NodeLine node={goal} />
          <ul className="ml-4">
            {children(goal.id).map((intent) => (
              <li key={intent.id}>
                <NodeLine node={intent} />
                <ul className="ml-4">
                  {children(intent.id).map((fact) => (
                    <li key={fact.id}>
                      <NodeLine node={fact} />
                      <ul className="ml-4">
                        {children(fact.id).map((finding) => (
                          <li key={finding.id}>
                            <NodeLine node={finding} />
                          </li>
                        ))}
                      </ul>
                    </li>
                  ))}
                </ul>
              </li>
            ))}
          </ul>
        </>
      )}
    </div>
  )
}

function NodeLine({ node }: { node: ScanNode }) {
  const severity = typeof node.payload.severity === 'string' ? node.payload.severity : null
  return (
    <div className="flex items-center gap-2 py-0.5">
      <span className="w-14 text-xs text-muted-foreground">{node.kind}</span>
      <span className={node.kind === 'finding' ? 'font-medium text-destructive' : ''}>{node.title}</span>
      <span className="text-xs text-muted-foreground">{severity ?? node.state}</span>
    </div>
  )
}
