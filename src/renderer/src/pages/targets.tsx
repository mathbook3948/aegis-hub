import { useState } from 'react'
import { Play, Plus, Search, Trash2, Wifi } from 'lucide-react'
import type { CurlResult, Target, TargetKind } from '@shared/api'
import { ErrorText, PageHeader, Panel, SelectField } from '@renderer/components/page'
import { Badge } from '@renderer/components/ui/badge'
import { Button } from '@renderer/components/ui/button'
import { Checkbox } from '@renderer/components/ui/checkbox'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger
} from '@renderer/components/ui/dialog'
import { Input } from '@renderer/components/ui/input'
import { Label } from '@renderer/components/ui/label'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@renderer/components/ui/table'
import { type Messages, useI18n } from '@renderer/i18n'
import { loadTargets } from '@renderer/lib/data'
import { useQuery } from '@renderer/lib/hooks'
import type { Navigate } from '@renderer/lib/route'
import { server } from '@renderer/lib/server'

const PLACEHOLDER: Record<TargetKind, string> = {
  url: 'https://app.example.com',
  host: 'app.example.com'
}

type TestState = { kind: 'testing' } | { kind: 'done'; result: CurlResult } | { kind: 'error'; message: string }

const KINDS: TargetKind[] = ['url', 'host']

export function Targets({ navigate }: { navigate: Navigate }) {
  const { t } = useI18n()
  const targets = useQuery(loadTargets)
  const [query, setQuery] = useState('')
  const [results, setResults] = useState<Record<number, TestState>>({})
  const [error, setError] = useState('')

  const run = async (work: () => Promise<unknown>) => {
    setError('')
    try {
      await work()
    } catch (e) {
      setError((e as Error).message)
    }
  }

  const remove = (id: number) =>
    run(async () => {
      await server.call('target.remove', { id })
      setResults(({ [id]: _removed, ...rest }) => rest)
      await targets.reload()
    })

  const scan = (id: number) =>
    run(async () => {
      const started = await server.call('scan.start', { targetId: id })
      navigate({ page: 'scans', scanId: started.id })
    })

  const probe = async (id: number) => {
    setResults((r) => ({ ...r, [id]: { kind: 'testing' } }))
    try {
      const result = await server.call('target.test', { id })
      setResults((r) => ({ ...r, [id]: { kind: 'done', result } }))
    } catch (e) {
      setResults((r) => ({ ...r, [id]: { kind: 'error', message: (e as Error).message } }))
    }
  }

  const all = targets.data ?? []
  const needle = query.trim().toLowerCase()
  const visible = needle ? all.filter((target) => target.value.toLowerCase().includes(needle)) : all

  return (
    <>
      <PageHeader
        title={t.nav.targets}
        description={t.targets.description}
        actions={<AddTarget onAdded={targets.reload} />}
      />
      <ErrorText>{error || targets.error}</ErrorText>
      <Panel>
        <div className="flex items-center gap-3 border-b p-3">
          <div className="relative w-72">
            <Search className="absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-muted-foreground" />
            <Input
              aria-label={t.targets.search}
              className="pl-8"
              placeholder={t.targets.search}
              value={query}
              onChange={(e) => setQuery(e.target.value)}
            />
          </div>
          <span className="text-xs text-muted-foreground">{t.common.count(visible.length, all.length)}</span>
        </div>
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead className="pl-4">{t.targets.target}</TableHead>
              <TableHead>{t.targets.kind}</TableHead>
              <TableHead>{t.targets.limits}</TableHead>
              <TableHead>{t.targets.added}</TableHead>
              <TableHead>{t.targets.lastTest}</TableHead>
              <TableHead className="pr-4 text-right">{t.common.actions}</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {visible.length === 0 ? (
              <TableRow>
                <TableCell colSpan={6} className="h-24 text-center text-muted-foreground">
                  {all.length === 0 ? t.targets.empty : t.targets.noMatch}
                </TableCell>
              </TableRow>
            ) : (
              visible.map((target) => (
                <TargetRow
                  key={target.id}
                  target={target}
                  result={results[target.id]}
                  probe={() => probe(target.id)}
                  scan={() => scan(target.id)}
                  remove={() => remove(target.id)}
                />
              ))
            )}
          </TableBody>
        </Table>
      </Panel>
    </>
  )
}

function TargetRow({
  target,
  result,
  probe,
  scan,
  remove
}: {
  target: Target
  result: TestState | undefined
  probe: () => void
  scan: () => void
  remove: () => void
}) {
  const { t, time } = useI18n()
  const summary = describe(result, t)
  return (
    <TableRow>
      <TableCell className="pl-4 font-medium">{target.value}</TableCell>
      <TableCell>
        <Badge variant="outline">{t.targetKind[target.kind]}</Badge>
      </TableCell>
      <TableCell className="text-xs text-muted-foreground tabular-nums">
        {t.targets.limitValue(target.ratePerMin, target.maxRequestsPerScan)}
      </TableCell>
      <TableCell className="text-xs text-muted-foreground tabular-nums">{time(target.createdAt)}</TableCell>
      <TableCell className="max-w-64 truncate text-xs text-muted-foreground" title={summary}>
        {summary}
      </TableCell>
      <TableCell className="pr-4">
        <div className="flex justify-end gap-1">
          <Button variant="outline" size="sm" onClick={probe} aria-label={t.targets.testLabel(target.value)}>
            <Wifi />
            {t.targets.test}
          </Button>
          <Button size="sm" onClick={scan} aria-label={t.targets.scanLabel(target.value)}>
            <Play />
            {t.targets.scan}
          </Button>
          <Button
            variant="ghost"
            size="icon-sm"
            className="text-destructive"
            onClick={remove}
            aria-label={t.targets.removeLabel(target.value)}
          >
            <Trash2 />
          </Button>
        </div>
      </TableCell>
    </TableRow>
  )
}

function describe(state: TestState | undefined, t: Messages): string {
  if (state === undefined) return '-'
  if (state.kind === 'testing') return t.targets.testing
  if (state.kind === 'error') return state.message
  const { status, durationMs, url, blockedRedirect } = state.result
  const redirect = blockedRedirect ? t.targets.blockedRedirect(blockedRedirect) : ''
  return t.targets.testResult(status, durationMs, url) + redirect
}

function AddTarget({ onAdded }: { onAdded: () => Promise<void> }) {
  const { t } = useI18n()
  const [open, setOpen] = useState(false)
  const [kind, setKind] = useState<TargetKind>('url')
  const [value, setValue] = useState('')
  const [owned, setOwned] = useState(false)
  const [error, setError] = useState('')

  const reset = (next: boolean) => {
    setOpen(next)
    if (next) return
    setValue('')
    setOwned(false)
    setError('')
  }

  const add = async () => {
    setError('')
    try {
      await server.call('target.create', { kind, value, ownerConfirmed: owned })
      reset(false)
      await onAdded()
    } catch (e) {
      setError((e as Error).message)
    }
  }

  return (
    <Dialog open={open} onOpenChange={reset}>
      <DialogTrigger asChild>
        <Button>
          <Plus />
          {t.targets.addTarget}
        </Button>
      </DialogTrigger>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{t.targets.addTarget}</DialogTitle>
          <DialogDescription>{t.targets.addDescription}</DialogDescription>
        </DialogHeader>
        <form
          id="add-target"
          className="grid gap-4"
          onSubmit={(e) => {
            e.preventDefault()
            if (owned && value.trim()) void add()
          }}
        >
          <div className="flex gap-2">
            <SelectField
              label={t.targets.targetKind}
              value={kind}
              options={KINDS.map((k) => ({ value: k, label: t.targetKind[k] }))}
              onChange={setKind}
              className="w-28"
            />
            <Input
              aria-label={t.targets.target}
              className="flex-1"
              placeholder={PLACEHOLDER[kind]}
              value={value}
              onChange={(e) => setValue(e.target.value)}
            />
          </div>
          <div className="flex items-center gap-2">
            <Checkbox id="owner-confirmed" checked={owned} onCheckedChange={(v) => setOwned(v === true)} />
            <Label htmlFor="owner-confirmed" className="font-normal text-muted-foreground">
              {t.targets.owner}
            </Label>
          </div>
          {error && <p className="text-sm text-destructive">{error}</p>}
        </form>
        <DialogFooter>
          <Button type="submit" form="add-target" disabled={!owned || !value.trim()}>
            {t.targets.add}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
