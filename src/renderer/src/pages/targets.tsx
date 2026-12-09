import { useState } from 'react'
import { Play, Plus, Search, Trash2, Wifi } from 'lucide-react'
import type { CurlResult, Target, TargetKind } from '@shared/api'
import { ErrorText, PageHeader, Panel } from '@renderer/components/page'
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
import { formatTime, loadTargets } from '@renderer/lib/data'
import { useQuery } from '@renderer/lib/hooks'
import type { Navigate } from '@renderer/lib/route'
import { server } from '@renderer/lib/server'

const PLACEHOLDER: Record<TargetKind, string> = {
  url: 'https://app.example.com',
  host: 'app.example.com'
}

export function Targets({ navigate }: { navigate: Navigate }) {
  const targets = useQuery(loadTargets)
  const [query, setQuery] = useState('')
  const [results, setResults] = useState<Record<number, CurlResult | string>>({})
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
    setResults((r) => ({ ...r, [id]: 'testing' }))
    try {
      const result = await server.call('target.test', { id })
      setResults((r) => ({ ...r, [id]: result }))
    } catch (e) {
      setResults((r) => ({ ...r, [id]: (e as Error).message }))
    }
  }

  const all = targets.data ?? []
  const needle = query.trim().toLowerCase()
  const visible = needle ? all.filter((t) => t.value.toLowerCase().includes(needle)) : all

  return (
    <>
      <PageHeader
        title="Targets"
        description="Hosts you own or are authorized to test"
        actions={<AddTarget onAdded={targets.reload} />}
      />
      <ErrorText>{error || targets.error}</ErrorText>
      <Panel>
        <div className="flex items-center gap-3 border-b p-3">
          <div className="relative w-72">
            <Search className="absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-muted-foreground" />
            <Input
              aria-label="Search targets"
              className="pl-8"
              placeholder="Search targets"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
            />
          </div>
          <span className="text-xs text-muted-foreground">
            {visible.length} / {all.length}
          </span>
        </div>
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead className="pl-4">Target</TableHead>
              <TableHead>Kind</TableHead>
              <TableHead>Limits</TableHead>
              <TableHead>Added</TableHead>
              <TableHead>Last test</TableHead>
              <TableHead className="pr-4 text-right">Actions</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {visible.length === 0 ? (
              <TableRow>
                <TableCell colSpan={6} className="h-24 text-center text-muted-foreground">
                  {all.length === 0 ? 'No targets yet. Add one to start scanning.' : 'No targets match.'}
                </TableCell>
              </TableRow>
            ) : (
              visible.map((t) => (
                <TargetRow
                  key={t.id}
                  target={t}
                  result={results[t.id]}
                  probe={() => probe(t.id)}
                  scan={() => scan(t.id)}
                  remove={() => remove(t.id)}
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
  result: CurlResult | string | undefined
  probe: () => void
  scan: () => void
  remove: () => void
}) {
  return (
    <TableRow>
      <TableCell className="pl-4 font-medium">{target.value}</TableCell>
      <TableCell>
        <Badge variant="outline">{target.kind}</Badge>
      </TableCell>
      <TableCell className="text-xs text-muted-foreground tabular-nums">
        {target.ratePerMin}/min, {target.maxRequestsPerScan} per scan
      </TableCell>
      <TableCell className="text-xs text-muted-foreground tabular-nums">{formatTime(target.createdAt)}</TableCell>
      <TableCell className="max-w-64 truncate text-xs text-muted-foreground" title={describe(result)}>
        {describe(result)}
      </TableCell>
      <TableCell className="pr-4">
        <div className="flex justify-end gap-1">
          <Button variant="outline" size="sm" onClick={probe} aria-label={`Test ${target.value}`}>
            <Wifi />
            Test
          </Button>
          <Button size="sm" onClick={scan} aria-label={`Start scan for ${target.value}`}>
            <Play />
            Scan
          </Button>
          <Button
            variant="ghost"
            size="icon-sm"
            className="text-destructive"
            onClick={remove}
            aria-label={`Remove ${target.value}`}
          >
            <Trash2 />
          </Button>
        </div>
      </TableCell>
    </TableRow>
  )
}

function describe(result: CurlResult | string | undefined): string {
  if (result === undefined) return '-'
  if (typeof result === 'string') return result
  const redirect = result.blockedRedirect ? `, blocked redirect to ${result.blockedRedirect}` : ''
  return `HTTP ${result.status} in ${result.durationMs} ms from ${result.url}${redirect}`
}

function AddTarget({ onAdded }: { onAdded: () => Promise<void> }) {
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
          Add target
        </Button>
      </DialogTrigger>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Add target</DialogTitle>
          <DialogDescription>Only add hosts you own or have written permission to test.</DialogDescription>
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
            <select
              aria-label="Target kind"
              className="h-9 rounded-md border border-input bg-transparent px-2 text-sm"
              value={kind}
              onChange={(e) => setKind(e.target.value as TargetKind)}
            >
              <option value="url">URL</option>
              <option value="host">Host</option>
            </select>
            <Input
              aria-label="Target"
              className="flex-1"
              placeholder={PLACEHOLDER[kind]}
              value={value}
              onChange={(e) => setValue(e.target.value)}
            />
          </div>
          <div className="flex items-center gap-2">
            <Checkbox id="owner-confirmed" checked={owned} onCheckedChange={(v) => setOwned(v === true)} />
            <Label htmlFor="owner-confirmed" className="font-normal text-muted-foreground">
              I own this host or am authorized to test it
            </Label>
          </div>
          {error && <p className="text-sm text-destructive">{error}</p>}
        </form>
        <DialogFooter>
          <Button type="submit" form="add-target" disabled={!owned || !value.trim()}>
            Add
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
