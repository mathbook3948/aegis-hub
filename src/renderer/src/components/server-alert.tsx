import { AlertTriangle } from 'lucide-react'
import { useState } from 'react'
import { useNow } from '@renderer/components/page'
import { useI18n } from '@renderer/i18n'
import { useServerEvent } from '@renderer/lib/hooks'

const STALE_AFTER_MS = 15_000

export function ServerAlert() {
  const { t } = useI18n()
  const heartbeat = useServerEvent('system.heartbeat')
  const [openedAt] = useState(() => Date.now())
  const now = useNow(true, 5000)

  if (now - (heartbeat?.at ?? openedAt) <= STALE_AFTER_MS) return null
  return (
    <div
      role="alert"
      className="flex shrink-0 items-center gap-2 border-b border-destructive/30 bg-destructive/10 px-4 py-2 text-sm text-destructive"
    >
      <AlertTriangle className="size-4 shrink-0" />
      {t.status.offline}
    </div>
  )
}
