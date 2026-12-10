import { MAX_MESSAGE_LENGTH, type OwnerMessage } from '@shared/api'
import { SendHorizontal } from 'lucide-react'
import { useState } from 'react'
import { ErrorText, ToneBadge } from '@renderer/components/page'
import { Button } from '@renderer/components/ui/button'
import { Textarea } from '@renderer/components/ui/textarea'
import { useI18n } from '@renderer/i18n'
import { server } from '@renderer/lib/server'

export function AgentChat({
  scanId,
  nodeId,
  messages,
  active,
  onSent
}: {
  scanId: number
  nodeId: number
  messages: OwnerMessage[]
  active: boolean
  onSent: () => void
}) {
  const { t, time } = useI18n()
  const [text, setText] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<unknown>(null)
  const trimmed = text.trim()
  const send = async () => {
    if (!trimmed || busy) return
    setBusy(true)
    setError(null)
    try {
      await server.call('scan.message', { scanId, nodeId, text: trimmed })
      setText('')
      onSent()
    } catch (err) {
      setError(err)
    } finally {
      setBusy(false)
    }
  }
  if (!active && messages.length === 0) return null
  return (
    <section className="flex flex-col gap-2">
      <h4 className="text-xs font-medium text-muted-foreground">{t.scans.agentChat}</h4>
      {messages.map((m) => (
        <div key={m.id} className="flex flex-col gap-1 rounded-md bg-muted/50 px-3 py-2">
          <div className="flex items-center gap-2 text-xs text-muted-foreground">
            <span className="tabular-nums">{time(m.createdAt)}</span>
            <ToneBadge tone={m.deliveredAt ? 'success' : 'muted'}>
              {m.deliveredAt ? t.scans.messageDelivered : t.scans.messagePending}
            </ToneBadge>
          </div>
          <p className="whitespace-pre-wrap break-words text-sm">{m.text}</p>
        </div>
      ))}
      {active && (
        <form
          className="flex items-end gap-2"
          onSubmit={(e) => {
            e.preventDefault()
            void send()
          }}
        >
          <Textarea
            aria-label={t.scans.agentChat}
            placeholder={t.scans.messagePlaceholder}
            value={text}
            maxLength={MAX_MESSAGE_LENGTH}
            rows={2}
            className="min-h-0 resize-none"
            onChange={(e) => setText(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
                e.preventDefault()
                void send()
              }
            }}
          />
          <Button type="submit" size="icon" aria-label={t.scans.sendMessage} disabled={busy || !trimmed}>
            <SendHorizontal />
          </Button>
        </form>
      )}
      <ErrorText error={error} />
    </section>
  )
}
