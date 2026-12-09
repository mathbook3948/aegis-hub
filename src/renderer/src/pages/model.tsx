import { useEffect, useRef, useState } from 'react'
import type { LlmSettings } from '@shared/api'
import { ErrorText, PageHeader, Panel } from '@renderer/components/page'
import { Button } from '@renderer/components/ui/button'
import { Input } from '@renderer/components/ui/input'
import { server } from '@renderer/lib/server'

const SELECT = 'h-9 rounded-md border border-input bg-transparent px-2 text-sm'

export function ModelSettings() {
  const [settings, setSettings] = useState<LlmSettings | null>(null)
  const [saved, setSaved] = useState('')
  const [error, setError] = useState('')
  const [apiKey, setApiKey] = useState('')
  const [busy, setBusy] = useState(false)
  const latest = useRef(0)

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
      setSaved(`Using ${next.provider} ${next.model}`)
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
      <PageHeader title="Model" description="The LLM that plans and runs every scan" />
      <ErrorText>{error}</ErrorText>
      <div className="grid gap-4">
        <Panel title="Provider and model">
          {settings && (
            <div className="flex flex-wrap items-center gap-2 p-4">
              <select
                aria-label="Provider"
                className={SELECT}
                value={settings.provider}
                onChange={(e) => pickProvider(e.target.value)}
              >
                {settings.providers.map((p) => (
                  <option key={p} value={p}>
                    {p}
                  </option>
                ))}
              </select>
              <select
                aria-label="Model"
                className={`${SELECT} min-w-0 flex-1`}
                value={settings.model}
                onChange={(e) => setSettings({ ...settings, model: e.target.value })}
              >
                {settings.models.map((m) => (
                  <option key={m.id} value={m.id}>
                    {m.name}
                  </option>
                ))}
              </select>
              <Button variant="outline" onClick={save}>
                Save
              </Button>
            </div>
          )}
          {saved && <p className="px-4 pb-4 text-xs text-muted-foreground">{saved}</p>}
        </Panel>
        <Panel title="API key">
          {settings && (
            <div className="flex gap-2 p-4 pb-2">
              <Input
                type="password"
                aria-label="API key"
                autoComplete="off"
                className="flex-1"
                placeholder={`API key for ${settings.provider}`}
                value={apiKey}
                onChange={(e) => setApiKey(e.target.value)}
              />
              <Button
                variant="outline"
                disabled={busy || !apiKey.trim() || settings.keyStorage === 'unavailable'}
                onClick={() => changeKey(true)}
              >
                Save key
              </Button>
              {settings.keySource === 'stored' && (
                <Button variant="outline" disabled={busy} onClick={() => changeKey(false)}>
                  Remove key
                </Button>
              )}
            </div>
          )}
          {settings && <p className="px-4 pb-4 text-xs text-muted-foreground">{keyStatus(settings)}</p>}
          {settings?.keyStorage === 'unavailable' && (
            <p className="px-4 pb-4 text-xs text-destructive">
              This computer cannot encrypt a key. Set the provider's environment variable instead.
            </p>
          )}
          {settings?.keyStorage === 'basic' && (
            <p className="px-4 pb-4 text-xs text-destructive">
              No OS keyring was found, so a saved key is only obfuscated on this computer.
            </p>
          )}
        </Panel>
      </div>
    </div>
  )
}

function keyStatus(settings: LlmSettings): string {
  if (settings.keySource === 'stored') return `API key for ${settings.provider} is saved encrypted on this computer.`
  if (settings.keySource === 'env') return `API key for ${settings.provider} comes from its environment variable.`
  return `No API key for ${settings.provider}. Enter it above.`
}
