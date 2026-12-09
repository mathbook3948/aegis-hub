import { useCallback, useEffect, useState, type ReactNode } from 'react'
import type { SystemInfo } from '@shared/api'
import { server } from './lib/server'
import { useServerEvent } from './lib/hooks'

function Card({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="mb-4 rounded-xl border border-zinc-200 bg-white px-5 py-4 dark:border-zinc-800 dark:bg-zinc-900">
      <h2 className="mb-3 text-sm font-semibold">{title}</h2>
      {children}
    </section>
  )
}

const buttonClass =
  'rounded-md border border-zinc-200 bg-zinc-50 px-3.5 py-1.5 text-sm hover:bg-zinc-100 dark:border-zinc-700 dark:bg-zinc-800 dark:hover:bg-zinc-700'

export default function App() {
  const [info, setInfo] = useState<SystemInfo | null>(null)
  const [text, setText] = useState('')
  const [reply, setReply] = useState('')
  const [error, setError] = useState('')
  const heartbeat = useServerEvent('system.heartbeat')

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

      <Card title="Background server">
        {info ? (
          <dl className="mb-3 grid grid-cols-[100px_1fr] gap-x-3 gap-y-1 text-sm">
            {rows.map(([k, v]) => (
              <div key={k} className="contents">
                <dt className="text-zinc-500">{k}</dt>
                <dd className="tabular-nums">{v}</dd>
              </div>
            ))}
          </dl>
        ) : (
          <p className="mb-3 text-sm text-zinc-500">connecting…</p>
        )}
        <button className={buttonClass} onClick={refresh}>
          Refresh
        </button>
        <p className="mt-3 text-xs text-zinc-500">
          heartbeat: {heartbeat ? new Date(heartbeat.at).toLocaleTimeString() : '-'}
        </p>
      </Card>

      <Card title="Echo">
        <div className="flex gap-2">
          <input
            className="flex-1 rounded-md border border-zinc-200 bg-transparent px-2.5 py-1.5 text-sm outline-none focus:border-zinc-400 dark:border-zinc-700"
            value={text}
            onChange={(e) => setText(e.target.value)}
            onKeyDown={(e) => e.key === 'Enter' && send()}
            placeholder="message"
          />
          <button className={buttonClass} onClick={send}>
            Send
          </button>
        </div>
        {reply && <p className="mt-3 text-sm">{reply}</p>}
      </Card>

      {error && <p className="text-sm text-red-500">{error}</p>}
    </main>
  )
}
