import { type ReactNode, useEffect, useRef, useState } from 'react'
import { CheckCircle2, Loader2, Trash2, XCircle } from 'lucide-react'
import { CUSTOM_PROVIDER, type LlmCheck, type LlmSettings } from '@shared/api'
import { ErrorText, FormRow, FormSection, PageHeader, SelectField } from '@renderer/components/page'
import { Button } from '@renderer/components/ui/button'
import { Input } from '@renderer/components/ui/input'
import { type Messages, useI18n } from '@renderer/i18n'
import { providerLabel, sortProviders } from '@renderer/lib/providers'
import { server } from '@renderer/lib/server'
import { cn } from '@renderer/lib/utils'

interface Draft {
  provider: string
  model: string
  baseUrl: string
  apiKey: string
}

type Notice =
  | { kind: 'idle' }
  | { kind: 'checking' }
  | { kind: 'check'; result: LlmCheck }
  | { kind: 'saved'; provider: string; model: string }
  | { kind: 'keyRemoved' }

const draftOf = (s: LlmSettings): Draft => ({ provider: s.provider, model: s.model, baseUrl: s.baseUrl, apiKey: '' })

export function ModelSettings() {
  const { t } = useI18n()
  const [settings, setSettings] = useState<LlmSettings | null>(null)
  const [draft, setDraft] = useState<Draft | null>(null)
  const [notice, setNotice] = useState<Notice>({ kind: 'idle' })
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const latest = useRef(0)

  const show = (next: LlmSettings) => {
    setSettings(next)
    setDraft(draftOf(next))
  }

  useEffect(() => {
    server
      .call('llm.get', {})
      .then((next) => {
        setSettings(next)
        setDraft(draftOf(next))
      })
      .catch((e: Error) => setError(e.message))
  }, [])

  const run = async (work: () => Promise<void>) => {
    setError('')
    setBusy(true)
    try {
      await work()
    } catch (e) {
      setError((e as Error).message)
    } finally {
      setBusy(false)
    }
  }

  const pickProvider = async (provider: string) => {
    setNotice({ kind: 'idle' })
    setError('')
    const request = ++latest.current
    try {
      const next = await server.call('llm.get', { provider })
      if (request === latest.current) show(next)
    } catch (e) {
      if (request === latest.current) setError((e as Error).message)
    }
  }

  const save = () =>
    run(async () => {
      if (!draft) return
      setNotice({ kind: 'idle' })
      const { provider, model, baseUrl, apiKey } = draft
      const saved = await server.call('llm.set', { provider, model, baseUrl })
      const next = apiKey.trim() ? await server.call('llm.setKey', { provider, apiKey }) : saved
      show(next)
      setNotice({
        kind: 'saved',
        provider: next.provider,
        model: next.models.find((m) => m.id === next.model)?.name ?? next.model
      })
    })

  const check = () =>
    run(async () => {
      if (!draft) return
      setNotice({ kind: 'checking' })
      const result = await server.call('llm.check', draft)
      setNotice({ kind: 'check', result })
    })

  const removeKey = () =>
    run(async () => {
      if (!draft) return
      const next = await server.call('llm.clearKey', { provider: draft.provider })
      setSettings(next)
      setDraft({ ...draft, apiKey: '' })
      setNotice({ kind: 'keyRemoved' })
    })

  if (!settings || !draft) {
    return (
      <div className="max-w-4xl">
        <PageHeader title={t.nav.model} description={t.model.description} />
        <ErrorText>{error}</ErrorText>
      </div>
    )
  }

  const custom = draft.provider === CUSTOM_PROVIDER
  const label = (id: string) => providerLabel(id, t.model.custom)
  const update = (patch: Partial<Draft>) => {
    setNotice({ kind: 'idle' })
    setDraft({ ...draft, ...patch })
  }
  const incomplete = custom && (!draft.baseUrl.trim() || !draft.model.trim())

  return (
    <div className="max-w-4xl">
      <PageHeader title={t.nav.model} description={t.model.description} />
      <ErrorText>{error}</ErrorText>
      <FormSection
        title={t.model.section}
        footer={
          <>
            <NoticeText notice={notice} t={t} label={label} />
            <Button variant="outline" className="ml-auto" disabled={busy || incomplete} onClick={check}>
              {t.model.check}
            </Button>
            <Button disabled={busy || incomplete} onClick={save}>
              {t.model.save}
            </Button>
          </>
        }
      >
        <FormRow id="llm-provider" label={t.model.provider} hint={t.model.providerHint}>
          <SelectField
            id="llm-provider"
            label={t.model.provider}
            value={draft.provider}
            options={sortProviders(settings.providers).map((p) => ({ value: p, label: label(p) }))}
            onChange={pickProvider}
            disabled={busy}
            className="w-full"
          />
        </FormRow>
        {custom ? (
          <>
            <FormRow id="llm-base-url" label={t.model.baseUrl} hint={t.model.baseUrlHint}>
              <Input
                id="llm-base-url"
                placeholder="http://localhost:11434/v1"
                value={draft.baseUrl}
                disabled={busy}
                onChange={(e) => update({ baseUrl: e.target.value })}
              />
            </FormRow>
            <FormRow id="llm-model-name" label={t.model.modelName} hint={t.model.modelNameHint}>
              <Input
                id="llm-model-name"
                placeholder="qwen2.5-coder:32b"
                value={draft.model}
                disabled={busy}
                onChange={(e) => update({ model: e.target.value })}
              />
            </FormRow>
          </>
        ) : (
          <FormRow id="llm-model" label={t.model.model} hint={t.model.modelHint}>
            <SelectField
              id="llm-model"
              label={t.model.model}
              value={draft.model}
              options={settings.models.map((m) => ({ value: m.id, label: m.name }))}
              onChange={(model) => update({ model })}
              disabled={busy}
              className="w-full"
            />
          </FormRow>
        )}
        <FormRow
          id="llm-api-key"
          label={t.model.apiKey}
          hint={custom ? `${t.model.apiKeyHint} ${t.model.customKeyHint}` : t.model.apiKeyHint}
        >
          <div className="flex gap-2">
            <Input
              id="llm-api-key"
              type="password"
              autoComplete="off"
              aria-label={t.model.apiKey}
              disabled={busy || settings.keyStorage === 'unavailable'}
              placeholder={keyPlaceholder(settings, t)}
              value={draft.apiKey}
              onChange={(e) => update({ apiKey: e.target.value })}
            />
            {settings.keySource === 'stored' && (
              <Button
                variant="outline"
                size="icon"
                className="shrink-0 text-destructive"
                disabled={busy}
                aria-label={t.model.removeKey}
                title={t.model.removeKey}
                onClick={removeKey}
              >
                <Trash2 />
              </Button>
            )}
          </div>
          <KeyStatus settings={settings} t={t} />
        </FormRow>
      </FormSection>
    </div>
  )
}

function KeyStatus({ settings, t }: { settings: LlmSettings; t: Messages }) {
  if (settings.keyStorage === 'unavailable') {
    return <p className="mt-2 text-xs text-destructive">{t.model.keyUnavailable}</p>
  }
  return (
    <>
      {settings.keySource === 'env' && <p className="mt-2 text-xs text-muted-foreground">{t.model.keyEnv}</p>}
      {settings.keySource === null && <p className="mt-2 text-xs text-muted-foreground">{t.model.keyMissing}</p>}
      {settings.keyStorage === 'basic' && <p className="mt-2 text-xs text-warning">{t.model.keyBasic}</p>}
    </>
  )
}

function NoticeText({ notice, t, label }: { notice: Notice; t: Messages; label: (id: string) => string }) {
  const line = (icon: ReactNode, text: string, tone: string) => (
    <p role="status" className={cn('flex min-w-0 items-center gap-1.5 text-xs', tone)}>
      {icon}
      <span className="truncate" title={text}>
        {text}
      </span>
    </p>
  )
  switch (notice.kind) {
    case 'idle':
      return null
    case 'checking':
      return line(<Loader2 className="size-3.5 animate-spin" />, t.model.checking, 'text-muted-foreground')
    case 'check':
      return notice.result.ok
        ? line(<CheckCircle2 className="size-3.5" />, t.model.checkOk(notice.result.ms), 'text-success')
        : line(<XCircle className="size-3.5" />, t.model.checkFailed(notice.result.error), 'text-destructive')
    case 'saved':
      return line(
        <CheckCircle2 className="size-3.5" />,
        t.model.saved(label(notice.provider), notice.model),
        'text-success'
      )
    case 'keyRemoved':
      return line(<CheckCircle2 className="size-3.5" />, t.model.keyRemoved, 'text-muted-foreground')
  }
}

function keyPlaceholder(settings: LlmSettings, t: Messages): string {
  if (settings.keyHint) return t.model.keyStoredPlaceholder(settings.keyHint)
  return settings.keySource === 'stored' ? t.model.keyStoredNoHint : t.model.keyPlaceholder
}
