import { useEffect, useState } from 'react'
import type { LlmSettings } from '@shared/api'
import { server } from '../lib/server'
import { Section } from './section'
import { Button } from './ui/button'
import { Input } from './ui/input'

const SELECT = 'h-9 rounded-md border border-input bg-transparent px-2 text-sm'

export function LlmSettingsCard() {
  const [settings, setSettings] = useState<LlmSettings | null>(null)
  const [saved, setSaved] = useState('')
  const [error, setError] = useState('')
  const [apiKey, setApiKey] = useState('')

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
    try {
      setSettings(await server.call('llm.get', { provider }))
    } catch (e) {
      setError((e as Error).message)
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
    try {
      const next = store
        ? await server.call('llm.setKey', { provider: settings.provider, apiKey })
        : await server.call('llm.clearKey', { provider: settings.provider })
      setSettings({ ...next, model: settings.model })
      setApiKey('')
    } catch (e) {
      setError((e as Error).message)
    }
  }

  return (
    <Section title="Model">
      {settings && (
        <div className="flex flex-wrap items-center gap-2">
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
      {settings && (
        <div className="mt-3 flex gap-2">
          <Input
            type="password"
            aria-label="API key"
            autoComplete="off"
            className="flex-1"
            placeholder={`API key for ${settings.provider}`}
            value={apiKey}
            onChange={(e) => setApiKey(e.target.value)}
          />
          <Button variant="outline" disabled={!apiKey.trim()} onClick={() => changeKey(true)}>
            Save key
          </Button>
          {settings.keySource === 'stored' && (
            <Button variant="outline" onClick={() => changeKey(false)}>
              Remove key
            </Button>
          )}
        </div>
      )}
      {settings && <p className="mt-2 text-xs text-muted-foreground">{keyStatus(settings)}</p>}
      {settings?.keyStorage === 'basic' && (
        <p className="mt-1 text-xs text-destructive">
          No OS keyring was found, so a saved key is only obfuscated on this computer.
        </p>
      )}
      {saved && <p className="mt-1 text-xs text-muted-foreground">{saved}</p>}
      {error && <p className="mt-2 text-sm text-destructive">{error}</p>}
    </Section>
  )
}

function keyStatus(settings: LlmSettings): string {
  if (settings.keySource === 'stored') return `API key for ${settings.provider} is saved encrypted on this computer.`
  if (settings.keySource === 'env') return `API key for ${settings.provider} comes from its environment variable.`
  return `No API key for ${settings.provider}. Enter it above.`
}
