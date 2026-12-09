import type { ReactNode } from 'react'
import { RefreshCw } from 'lucide-react'
import { useI18n } from '@renderer/i18n'
import { useQuery } from '@renderer/lib/hooks'
import { server } from '@renderer/lib/server'
import { Panel } from './page'
import { Button } from './ui/button'

const loadInfo = () => server.call('system.info')

export function Diagnostics() {
  const info = useQuery(loadInfo)
  const { t } = useI18n()

  const rows: [string, ReactNode][] = info.data
    ? [
        [t.diagnostics.pid, info.data.pid],
        [t.diagnostics.platform, info.data.platform],
        [t.diagnostics.node, info.data.nodeVersion],
        [t.diagnostics.uptime, `${info.data.uptimeSec}s`],
        [t.diagnostics.memory, `${info.data.memoryMB} MB`]
      ]
    : []

  return (
    <Panel
      title={t.diagnostics.title}
      actions={
        <Button variant="ghost" size="sm" className="h-7 text-xs" onClick={info.reload}>
          <RefreshCw />
          {t.common.refresh}
        </Button>
      }
    >
      {info.error && <p className="px-4 pt-3 text-sm text-destructive">{info.error}</p>}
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
        <p className="px-4 py-3 text-sm text-muted-foreground">{t.status.connecting}</p>
      )}
    </Panel>
  )
}
