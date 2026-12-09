import { useEffect, useRef, useState } from 'react'
import type { LlmSettings } from '@shared/api'
import { ErrorText, PageHeader, Panel, SelectField } from '@renderer/components/page'
import { Button } from '@renderer/components/ui/button'
import { Input } from '@renderer/components/ui/input'
import { type Messages, useI18n } from '@renderer/i18n'
import { server } from '@renderer/lib/server'

export function ModelSettings() {
  const [settings, setSettings] = useState<LlmSettings | null>(null)
  const [saved, setSaved] = useState('')
  const [error, setError] = useState('')
  const [apiKey, setApiKey] = useState('')
  const [busy, setBusy] = useState(false)
  const latest = useRef(0)
  const { t } = useI18n()

  useEffect(() => {
    server
      .call('llm.get', {})
      .then(setSettings)
      .catch((e: Error) => setError(e.message))
  }, [])

  const pickProvider = async (provider: string) => {
    setSaved('')
    setError('')
    setApiKey('')
    const request = ++latest.current
    try {
      const next = await server.call('llm.get', { provider })
      if (request === latest.current) setSettings(next)
    } catch (e) {
      if (request === latest.current) setError((e as Error).message)
    }
  }

  const save = async () => {
    if (!settings) return
    setError('')
    try {
      const next = await server.call('llm.set', { provider: settings.provider, model: settings.model })
      setSettings(next)
      setSaved(t.model.using(next.provider, next.model))
    } catch (e) {
      setError((e as Error).message)
    }
  }

  const changeKey = async (store: boolean) => {
    if (!settings) return
    setError('')
    setSaved('')
    setBusy(true)
    const provider = settings.provider
    try {
      const next = store
        ? await server.call('llm.setKey', { provider, apiKey })
        : await server.call('llm.clearKey', { provider })
      setSettings((prev) =>
        prev?.provider === provider
          ? { ...prev, apiKeyFound: next.apiKeyFound, keySource: next.keySource, keyStorage: next.keyStorage }
          : prev
      )
      setApiKey('')
    } catch (e) {
      setError((e as Error).message)
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="max-w-3xl">
      <PageHeader title={t.nav.model} description={t.model.description} />
      <ErrorText>{error}</ErrorText>
      <div className="grid gap-4">
        <Panel title={t.model.providerAndModel}>
          {settings && (
            <div className="flex flex-wrap items-center gap-2 p-4">
              <SelectField
                label={t.model.provider}
                value={settings.provider}
                options={settings.providers.map((p) => ({ value: p, label: p }))}
                onChange={pickProvider}
                className="w-44"
              />
              <SelectField
                label={t.model.model}
                value={settings.model}
                options={settings.models.map((m) => ({ value: m.id, label: m.name }))}
                onChange={(model) => setSettings({ ...settings, model })}
                className="min-w-0 flex-1"
              />
              <Button variant="outline" onClick={save}>
                {t.common.save}
              </Button>
            </div>
          )}
          {saved && <p className="px-4 pb-4 text-xs text-muted-foreground">{saved}</p>}
        </Panel>
        <Panel title={t.model.apiKey}>
          {settings && (
            <div className="flex gap-2 p-4 pb-2">
              <Input
                type="password"
                aria-label={t.model.apiKey}
                autoComplete="off"
                className="flex-1"
                placeholder={t.model.keyPlaceholder(settings.provider)}
                value={apiKey}
                onChange={(e) => setApiKey(e.target.value)}
              />
              <Button
                variant="outline"
                disabled={busy || !apiKey.trim() || settings.keyStorage === 'unavailable'}
                onClick={() => changeKey(true)}
              >
                {t.model.saveKey}
              </Button>
              {settings.keySource === 'stored' && (
                <Button variant="outline" disabled={busy} onClick={() => changeKey(false)}>
                  {t.model.removeKey}
                </Button>
              )}
            </div>
          )}
          {settings && <p className="px-4 pb-4 text-xs text-muted-foreground">{keyStatus(settings, t)}</p>}
          {settings?.keyStorage === 'unavailable' && (
            <p className="px-4 pb-4 text-xs text-destructive">{t.model.keyUnavailable}</p>
          )}
          {settings?.keyStorage === 'basic' && <p className="px-4 pb-4 text-xs text-destructive">{t.model.keyBasic}</p>}
        </Panel>
      </div>
    </div>
  )
}

function keyStatus(settings: LlmSettings, t: Messages): string {
  if (settings.keySource === 'stored') return t.model.keyStored(settings.provider)
  if (settings.keySource === 'env') return t.model.keyEnv(settings.provider)
  return t.model.keyMissing(settings.provider)
}
