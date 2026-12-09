import { useCallback, useEffect, useState } from 'react'
import type { CurlResult, Target, TargetKind } from '@shared/api'
import { server } from '../lib/server'
import { Section } from './section'
import { Button } from './ui/button'
import { Input } from './ui/input'

const PLACEHOLDER: Record<TargetKind, string> = {
  url: 'https://app.example.com',
  host: 'app.example.com'
}

export function useTargets() {
  const [targets, setTargets] = useState<Target[]>([])
  const [error, setError] = useState('')
  const refresh = useCallback(
    () =>
      server
        .call('target.list')
        .then((list) => {
          setTargets(list)
          setError('')
        })
        .catch((e: Error) => setError(e.message)),
    []
  )
  useEffect(() => {
    void refresh()
  }, [refresh])
  return { targets, refresh, error }
}

export function Targets({
  targets,
  refresh,
  loadError
}: {
  targets: Target[]
  refresh: () => Promise<void>
  loadError: string
}) {
  const [kind, setKind] = useState<TargetKind>('url')
  const [value, setValue] = useState('')
  const [owned, setOwned] = useState(false)
  const [results, setResults] = useState<Record<number, CurlResult | string>>({})
  const [error, setError] = useState('')

  const add = async () => {
    setError('')
    try {
      await server.call('target.create', { kind, value, ownerConfirmed: owned })
      setValue('')
      setOwned(false)
      await refresh()
    } catch (e) {
      setError((e as Error).message)
    }
  }

  const remove = async (id: number) => {
    setError('')
    try {
      await server.call('target.remove', { id })
      setResults(({ [id]: _removed, ...rest }) => rest)
      await refresh()
    } catch (e) {
      setError((e as Error).message)
    }
  }

  const probe = async (id: number) => {
    setResults((r) => ({ ...r, [id]: 'testing' }))
    try {
      const result = await server.call('target.test', { id })
      setResults((r) => ({ ...r, [id]: result }))
    } catch (e) {
      setResults((r) => ({ ...r, [id]: (e as Error).message }))
    }
  }

  return (
    <Section title="Targets">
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
        <Button onClick={add} disabled={!owned || !value.trim()}>
          Add
        </Button>
      </div>
      <label className="mt-2 flex items-center gap-2 text-sm text-muted-foreground">
        <input type="checkbox" checked={owned} onChange={(e) => setOwned(e.target.checked)} />I own this host or am
        authorized to test it
      </label>
      {(error || loadError) && <p className="mt-2 text-sm text-destructive">{error || loadError}</p>}
      <ul className="mt-4 divide-y">
        {targets.map((t) => (
          <li key={t.id} className="py-2">
            <div className="flex items-center gap-2">
              <span className="rounded border px-1.5 text-xs text-muted-foreground">{t.kind}</span>
              <span className="flex-1 truncate text-sm">{t.value}</span>
              <Button variant="outline" size="sm" onClick={() => probe(t.id)} aria-label={`Test ${t.value}`}>
                Test
              </Button>
              <Button variant="ghost" size="sm" onClick={() => remove(t.id)} aria-label={`Remove ${t.value}`}>
                Remove
              </Button>
            </div>
            <TestResult result={results[t.id]} />
          </li>
        ))}
      </ul>
    </Section>
  )
}

function TestResult({ result }: { result: CurlResult | string | undefined }) {
  if (result === undefined) return null
  if (typeof result === 'string') return <p className="mt-1 text-xs text-muted-foreground">{result}</p>
  return (
    <p className="mt-1 truncate text-xs text-muted-foreground">
      HTTP {result.status} in {result.durationMs} ms from {result.url}
      {result.blockedRedirect && `, blocked redirect to ${result.blockedRedirect}`}
    </p>
  )
}
