import { MAX_HINT_LENGTH, type ScanHint } from '@shared/api'
import { Lightbulb, Send } from 'lucide-react'
import { useState } from 'react'
import { ErrorText, ToneBadge } from '@renderer/components/page'
import { Button } from '@renderer/components/ui/button'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger
} from '@renderer/components/ui/dialog'
import { Textarea } from '@renderer/components/ui/textarea'
import { useI18n } from '@renderer/i18n'
import { server } from '@renderer/lib/server'

export function HintButton({ scanId, onSent }: { scanId: number; onSent: () => void }) {
  const { t } = useI18n()
  const [open, setOpen] = useState(false)
  const [text, setText] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<unknown>(null)
  const trimmed = text.trim()

  const reset = (next: boolean) => {
    setOpen(next)
    if (!next) {
      setText('')
      setError(null)
    }
  }

  const send = async () => {
    setBusy(true)
    setError(null)
    try {
      await server.call('scan.hint', { scanId, text: trimmed })
      reset(false)
      onSent()
    } catch (e) {
      setError(e)
    } finally {
      setBusy(false)
    }
  }

  return (
    <Dialog open={open} onOpenChange={reset}>
      <DialogTrigger asChild>
        <Button variant="outline">
          <Lightbulb />
          {t.scans.sendHint}
        </Button>
      </DialogTrigger>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{t.scans.sendHint}</DialogTitle>
          <DialogDescription>{t.scans.hintDescription}</DialogDescription>
        </DialogHeader>
        <form
          id="scan-hint"
          className="grid gap-2"
          onSubmit={(e) => {
            e.preventDefault()
            if (trimmed) void send()
          }}
        >
          <Textarea
            aria-label={t.scans.hint}
            placeholder={t.scans.hintPlaceholder}
            value={text}
            maxLength={MAX_HINT_LENGTH}
            rows={5}
            onChange={(e) => setText(e.target.value)}
          />
          <p className="text-right text-xs text-muted-foreground tabular-nums">
            {text.length} / {MAX_HINT_LENGTH}
          </p>
          <ErrorText error={error} />
        </form>
        <DialogFooter>
          <Button type="submit" form="scan-hint" disabled={busy || !trimmed}>
            <Send />
            {t.scans.send}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}

export function HintList({ hints }: { hints: ScanHint[] }) {
  const { t, time } = useI18n()
  return (
    <ol className="divide-y">
      {hints.map((h) => (
        <li key={h.id} className="flex items-start gap-3 px-4 py-3">
          <Lightbulb className="mt-0.5 size-4 shrink-0 text-amber-500" />
          <p className="min-w-0 flex-1 whitespace-pre-wrap break-words text-sm">{h.text}</p>
          <span className="shrink-0 text-xs text-muted-foreground tabular-nums">{time(h.createdAt)}</span>
          <ToneBadge tone={h.readAt ? 'success' : 'warning'}>
            {h.readAt ? t.scans.hintRead : t.scans.hintPending}
          </ToneBadge>
        </li>
      ))}
    </ol>
  )
}
