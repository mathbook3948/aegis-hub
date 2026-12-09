import { useState, type ReactNode } from 'react'
import { RefreshCw } from 'lucide-react'
import { ErrorText, PageHeader, Panel } from '@renderer/components/page'
import { Button } from '@renderer/components/ui/button'
import { Input } from '@renderer/components/ui/input'
import { useQuery, useServerEvent } from '@renderer/lib/hooks'
import { server } from '@renderer/lib/server'

const loadInfo = () => server.call('system.info')

export function ServerStatus() {
  const info = useQuery(loadInfo)
  const heartbeat = useServerEvent('system.heartbeat')
  const [text, setText] = useState('')
  const [reply, setReply] = useState('')
  const [error, setError] = useState('')

  const send = async () => {
    try {
      const res = await server.call('echo.say', { text })
      setReply(res.text)
    } catch (e) {
      setError((e as Error).message)
    }
  }

  const rows: [string, ReactNode][] = info.data
    ? [
        ['PID', info.data.pid],
        ['Platform', info.data.platform],
        ['Node', info.data.nodeVersion],
        ['Uptime', `${info.data.uptimeSec}s`],
        ['Memory', `${info.data.memoryMB} MB`]
      ]
    : []

  return (
    <div className="max-w-3xl">
      <PageHeader
        title="Server"
        description="The background process that runs scans and keeps the database"
        actions={
          <Button variant="outline" size="sm" onClick={info.reload}>
            <RefreshCw />
            Refresh
          </Button>
        }
      />
      <ErrorText>{info.error || error}</ErrorText>
      <div className="grid gap-4">
        <Panel title="Status">
          {info.data ? (
            <dl className="divide-y text-sm">
              {rows.map(([k, v]) => (
                <div key={k} className="grid grid-cols-[140px_1fr] px-4 py-2.5">
                  <dt className="text-muted-foreground">{k}</dt>
                  <dd className="tabular-nums">{v}</dd>
                </div>
              ))}
            </dl>
          ) : (
            <p className="px-4 py-3 text-sm text-muted-foreground">connecting...</p>
          )}
          <p className="border-t px-4 py-2.5 text-xs text-muted-foreground">
            heartbeat: {heartbeat ? new Date(heartbeat.at).toLocaleTimeString() : '-'}
          </p>
        </Panel>
        <Panel title="Echo">
          <div className="flex gap-2 p-4">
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
          {reply && <p className="px-4 pb-4 text-sm">{reply}</p>}
        </Panel>
      </div>
    </div>
  )
}
