import { useEffect, useState } from 'react'
import { useI18n } from '@renderer/i18n'
import { useServerEvent } from '@renderer/lib/hooks'
import { cn } from '@renderer/lib/utils'

const STALE_AFTER_MS = 15_000

export function ServerIndicator() {
  const { t, clock } = useI18n()
  const heartbeat = useServerEvent('system.heartbeat')
  const [now, setNow] = useState(() => Date.now())

  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 5000)
    return () => clearInterval(timer)
  }, [])

  const state = !heartbeat ? 'connecting' : now - heartbeat.at > STALE_AFTER_MS ? 'offline' : 'online'
  return (
    <div
      className="ml-auto flex items-center gap-1.5 text-xs text-muted-foreground"
      data-server-state={state}
      title={heartbeat ? t.status.lastHeartbeat(clock(heartbeat.at)) : undefined}
    >
      <span
        className={cn(
          'size-2 rounded-full',
          state === 'online' && 'bg-success',
          state === 'offline' && 'bg-destructive',
          state === 'connecting' && 'animate-pulse bg-muted-foreground'
        )}
      />
      {t.status[state]}
    </div>
  )
}
