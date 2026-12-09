import { useCallback, useEffect, useRef, useState } from 'react'
import type { Finding, RetestOutcome, Severity } from '@shared/api'
import { server } from '../lib/server'
import { Section } from './section'
import { Badge } from './ui/badge'
import { Button } from './ui/button'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from './ui/table'

const SEVERITY_VARIANT: Record<Severity, 'destructive' | 'default' | 'secondary' | 'outline'> = {
  critical: 'destructive',
  high: 'destructive',
  medium: 'default',
  low: 'secondary',
  info: 'outline'
}

const RETEST_LABEL: Record<RetestOutcome, string> = {
  running: 'Retesting',
  'still-present': 'Still present',
  fixed: 'Fixed',
  inconclusive: 'Retest inconclusive'
}

export function Findings() {
  const [findings, setFindings] = useState<Finding[]>([])
  const [open, setOpen] = useState<number | null>(null)
  const [showDismissed, setShowDismissed] = useState(false)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState<number | null>(null)
  const latest = useRef(0)

  const load = useCallback(() => {
    const request = ++latest.current
    return server
      .call('finding.list', {})
      .then((list) => {
        if (request !== latest.current) return
        setFindings(list)
        setError('')
      })
      .catch((e: Error) => {
        if (request === latest.current) setError(e.message)
      })
  }, [])

  useEffect(() => {
    void load()
  }, [load])

  useEffect(() => server.on('scan.updated', () => void load()), [load])

  const act = async (id: number, work: () => Promise<unknown>) => {
    setError('')
    setBusy(id)
    try {
      await work()
      await load()
    } catch (e) {
      setError((e as Error).message)
    } finally {
      setBusy(null)
    }
  }

  const visible = findings.filter((f) => showDismissed || f.state === 'confirmed')
  const dismissed = findings.length - findings.filter((f) => f.state === 'confirmed').length

  return (
    <Section title="Findings">
      {visible.length === 0 ? (
        <p className="text-sm text-muted-foreground">No findings yet.</p>
      ) : (
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Severity</TableHead>
              <TableHead>Finding</TableHead>
              <TableHead>Status</TableHead>
              <TableHead className="text-right">Actions</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {visible.map((f) => (
              <FindingRow
                key={f.id}
                finding={f}
                open={open === f.id}
                toggle={() => setOpen(open === f.id ? null : f.id)}
                busy={busy === f.id}
                retest={() => act(f.id, () => server.call('finding.retest', { findingId: f.id }))}
                setState={(state) => act(f.id, () => server.call('finding.setState', { findingId: f.id, state }))}
              />
            ))}
          </TableBody>
        </Table>
      )}
      {dismissed > 0 && (
        <Button className="mt-2" variant="ghost" size="sm" onClick={() => setShowDismissed(!showDismissed)}>
          {showDismissed ? 'Hide dismissed' : `Show dismissed (${dismissed})`}
        </Button>
      )}
      {error && <p className="mt-2 text-sm text-destructive">{error}</p>}
    </Section>
  )
}

function FindingRow({
  finding,
  open,
  toggle,
  busy,
  retest,
  setState
}: {
  finding: Finding
  open: boolean
  toggle: () => void
  busy: boolean
  retest: () => void
  setState: (state: Finding['state']) => void
}) {
  const status =
    finding.state === 'dismissed' ? 'Dismissed' : finding.retest ? RETEST_LABEL[finding.retest.outcome] : 'Open'
  return (
    <>
      <TableRow>
        <TableCell>
          <Badge variant={SEVERITY_VARIANT[finding.severity]}>{finding.severity}</Badge>
        </TableCell>
        <TableCell className="max-w-72 whitespace-normal">
          <button type="button" className="text-left font-medium hover:underline" onClick={toggle}>
            {finding.title}
          </button>
          <div className="text-xs text-muted-foreground">
            {finding.target}
            {finding.category && `, ${finding.category}`}
          </div>
        </TableCell>
        <TableCell className="text-xs">{status}</TableCell>
        <TableCell className="text-right">
          <div className="flex justify-end gap-1">
            <Button
              variant="outline"
              size="sm"
              disabled={busy || finding.retest?.outcome === 'running'}
              aria-label={`Retest ${finding.title}`}
              onClick={retest}
            >
              Retest
            </Button>
            <Button
              variant="ghost"
              size="sm"
              disabled={busy}
              aria-label={`${finding.state === 'confirmed' ? 'Dismiss' : 'Restore'} ${finding.title}`}
              onClick={() => setState(finding.state === 'confirmed' ? 'dismissed' : 'confirmed')}
            >
              {finding.state === 'confirmed' ? 'Dismiss' : 'Restore'}
            </Button>
          </div>
        </TableCell>
      </TableRow>
      {open && (
        <TableRow>
          <TableCell colSpan={4} className="whitespace-pre-wrap text-xs">
            <p className="mb-2">{finding.detail}</p>
            <pre className="max-h-64 overflow-auto rounded-md bg-muted p-2">{finding.evidence}</pre>
          </TableCell>
        </TableRow>
      )}
    </>
  )
}
