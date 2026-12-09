import { useCallback, useEffect, useState, type ReactNode } from 'react'
import type { SystemInfo } from '@shared/api'
import { Button } from './components/ui/button'
import { Section } from './components/section'
import { Findings } from './components/findings'
import { LlmSettingsCard } from './components/llm-settings'
import { Scans } from './components/scans'
import { Targets, useTargets } from './components/targets'
import { Input } from './components/ui/input'
import { server } from './lib/server'
import { useServerEvent } from './lib/hooks'

export default function App() {
  const [info, setInfo] = useState<SystemInfo | null>(null)
  const [text, setText] = useState('')
  const [reply, setReply] = useState('')
  const [error, setError] = useState('')
  const heartbeat = useServerEvent('system.heartbeat')
  const targets = useTargets()

  const refresh = useCallback(
    () =>
      server
        .call('system.info')
        .then(setInfo)
        .catch((e: Error) => setError(e.message)),
    []
  )

  useEffect(() => {
    void refresh()
  }, [refresh])

  const send = async () => {
    try {
      const res = await server.call('echo.say', { text })
      setReply(res.text)
    } catch (e) {
      setError((e as Error).message)
    }
  }

  const rows: [string, ReactNode][] = info
    ? [
        ['PID', info.pid],
        ['Platform', info.platform],
        ['Node', info.nodeVersion],
        ['Uptime', `${info.uptimeSec}s`],
        ['Memory', `${info.memoryMB} MB`]
      ]
    : []

  return (
    <main className="mx-auto max-w-2xl px-6 py-8">
      <h1 className="mb-6 text-3xl font-bold tracking-tight">Aegis Hub</h1>

      <Targets targets={targets.targets} refresh={targets.refresh} loadError={targets.error} />
      <Scans targets={targets.targets} />
      <Findings />
      <LlmSettingsCard />

      <Section title="Background server">
        {info ? (
          <dl className="mb-3 grid grid-cols-[100px_1fr] gap-x-3 gap-y-1 text-sm">
            {rows.map(([k, v]) => (
              <div key={k} className="contents">
                <dt className="text-muted-foreground">{k}</dt>
                <dd className="tabular-nums">{v}</dd>
              </div>
            ))}
          </dl>
        ) : (
          <p className="mb-3 text-sm text-muted-foreground">connecting…</p>
        )}
        <Button variant="outline" size="sm" onClick={refresh}>
          Refresh
        </Button>
        <p className="mt-3 text-xs text-muted-foreground">
          heartbeat: {heartbeat ? new Date(heartbeat.at).toLocaleTimeString() : '-'}
        </p>
      </Section>

      <Section title="Echo">
        <div className="flex gap-2">
          <Input
            className="flex-1"
            value={text}
            onChange={(e) => setText(e.target.value)}
            onKeyDown={(e) => e.key === 'Enter' && send()}
            placeholder="message"
          />
          <Button variant="outline" onClick={send}>
            Send
          </Button>
        </div>
        {reply && <p className="mt-3 text-sm">{reply}</p>}
      </Section>

      {error && <p className="text-sm text-destructive">{error}</p>}
    </main>
  )
}
