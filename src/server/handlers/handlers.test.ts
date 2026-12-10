import { afterEach, describe, expect, test } from 'vitest'
import { openDatabase, type AegisDb } from '../db'
import type { KeyStorage } from '@shared/protocol'
import { resolveScanModels } from '../llm'
import type { LlmConnectionDraft } from '@shared/api'
import { ScanRunner } from '../scan/runner'
import { SecretTimeoutError, type Secrets } from '../secrets'
import { createHandlers } from './index'
import { message } from '@shared/i18n/messages'

function fakeSecrets(storage: KeyStorage = 'os'): Secrets {
  return {
    status: async () => storage,
    encrypt: async (text) => `enc:${[...text].reverse().join('')}`,
    decrypt: async (text) => {
      if (!text.startsWith('enc:')) throw new Error('Error while decrypting the ciphertext')
      return { text: [...text.slice(4)].reverse().join(''), reencrypt: false }
    }
  }
}

const dbs: AegisDb[] = []

function handlers(fetchImpl?: typeof fetch, secrets = fakeSecrets(), db = openDatabase(':memory:')) {
  dbs.push(db)
  const runner = new ScanRunner(db, {
    resolveLlm: () => {
      throw new Error('no llm in this test')
    },
    onUpdate: () => undefined
  })
  return createHandlers(db, runner, secrets, fetchImpl)
}

afterEach(() => {
  for (const db of dbs.splice(0)) db.close()
})

describe('system and echo', () => {
  test('echo.say prefixes the text', async () => {
    expect(await handlers()['echo.say']({ text: 'hello' })).toEqual({ text: 'server says: hello' })
  })

  test('system.ping answers pong with a numeric timestamp', async () => {
    const reply = await handlers()['system.ping']()
    expect(reply.pong).toBe(true)
    expect(typeof reply.at).toBe('number')
  })

  test('system.info describes this process', async () => {
    const info = await handlers()['system.info']()
    expect(info.pid).toBe(process.pid)
    expect(info.platform).toBe(process.platform)
  })
})

describe('targets', () => {
  test('creates, lists and removes a target', async () => {
    const h = handlers()
    const target = await h['target.create']({ kind: 'host', value: 'App.Example.com', ownerConfirmed: true })
    expect(target).toMatchObject({ kind: 'host', value: 'app.example.com', host: 'app.example.com' })
    expect(target.ownerConfirmedAt).toMatch(/^\d{4}-\d{2}-\d{2}T/)
    expect(await h['target.list']()).toEqual([target])
    expect(await h['target.remove']({ id: target.id })).toEqual({ removed: true })
    expect(await h['target.list']()).toEqual([])
  })

  test('refuses to remove a target while its scan runs', async () => {
    const db = openDatabase(':memory:')
    dbs.push(db)
    const runner = new ScanRunner(db, {
      resolveLlm: async () => {
        throw new Error('no llm in this test')
      },
      onUpdate: () => undefined
    })
    const h = createHandlers(db, runner, fakeSecrets())
    const target = await h['target.create']({ kind: 'host', value: 'app.example.com', ownerConfirmed: true })
    runner.store.markRunning(runner.store.ensureScan(target.id).id)
    await expect(h['target.remove']({ id: target.id })).rejects.toThrow(/cancel the running scan/i)
    expect(await h['target.list']()).toHaveLength(1)
    await expect(
      h['target.update']({
        id: target.id,
        ratePerMin: 10,
        maxRequestsPerScan: 10,
        allowWriteMethods: true,
        excludedPaths: [],
        note: ''
      })
    ).rejects.toThrow(/while a scan of this target is running/)
  })

  test('refuses a target whose ownership is not confirmed', async () => {
    await expect(
      handlers()['target.create']({ kind: 'url', value: 'https://example.com', ownerConfirmed: false })
    ).rejects.toThrow(/own this host/)
  })

  test('tests a target only through its own host', async () => {
    const seen: string[] = []
    const fake: typeof fetch = async (input) => {
      seen.push(String(input))
      return new Response('pong', { status: 200 })
    }
    const h = handlers(fake)
    const target = await h['target.create']({ kind: 'url', value: 'https://example.com/health', ownerConfirmed: true })
    expect(await h['target.test']({ id: target.id })).toMatchObject({ status: 200, body: 'pong' })
    expect(seen).toEqual(['https://example.com/health'])
  })

  test('falls back to http when https fails for a host target', async () => {
    const seen: string[] = []
    const fake: typeof fetch = async (input) => {
      seen.push(String(input))
      if (String(input).startsWith('https:')) throw new Error('connection refused')
      return new Response('plain', { status: 200 })
    }
    const h = handlers(fake)
    const target = await h['target.create']({ kind: 'host', value: '10.0.0.5', ownerConfirmed: true })
    expect(await h['target.test']({ id: target.id })).toMatchObject({ status: 200 })
    expect(seen).toEqual(['https://10.0.0.5/', 'http://10.0.0.5/'])
  })

  test('reports an unknown target id', async () => {
    await expect(handlers()['target.test']({ id: 42 })).rejects.toThrow(/does not exist/)
  })
})

describe('target settings', () => {
  test('updates limits, excluded paths and the note, and validates them', async () => {
    const h = handlers()
    const target = await h['target.create']({ kind: 'host', value: 'app.example.com', ownerConfirmed: true })
    const base = { id: target.id, ratePerMin: 30, maxRequestsPerScan: 200, allowWriteMethods: true, note: ' staging ' }
    const updated = await h['target.update']({ ...base, excludedPaths: [' /logout ', '', '/logout', '/admin/delete'] })
    expect(updated).toMatchObject({ ...base, note: 'staging', excludedPaths: ['/logout', '/admin/delete'] })
    expect((await h['target.list']())[0]).toEqual(updated)
    await expect(h['target.update']({ ...base, ratePerMin: 0, excludedPaths: [] })).rejects.toThrow(/from 1 to 600/)
    await expect(h['target.update']({ ...base, maxRequestsPerScan: 1.5, excludedPaths: [] })).rejects.toThrow(
      /whole number/
    )
    await expect(h['target.update']({ ...base, excludedPaths: ['logout'] })).rejects.toThrow(/start with \//)
    await expect(h['target.update']({ ...base, id: 999, excludedPaths: [] })).rejects.toThrow(/does not exist/)
    expect(await h['target.assets']({ id: target.id, kind: 'url' })).toEqual({ items: [], next: null })
  })

  test('stores excluded paths normalized and refuses ones that never match', async () => {
    const h = handlers()
    const target = await h['target.create']({ kind: 'host', value: 'app.example.com', ownerConfirmed: true })
    const base = { id: target.id, ratePerMin: 60, maxRequestsPerScan: 100, allowWriteMethods: false, note: '' }
    const updated = await h['target.update']({ ...base, excludedPaths: ['/Admin/Delete/', '/admin//delete', '/a/./b'] })
    expect(updated.excludedPaths).toEqual(['/admin/delete', '/a/b'])
    for (const bad of ['/', '/a?b', '/a#b', '/%ff']) {
      await expect(h['target.update']({ ...base, excludedPaths: [bad] })).rejects.toThrow(/start with/)
    }
    await expect(h['target.update']({ ...base, excludedPaths: 'x' as unknown as string[] })).rejects.toThrow(
      /start with/
    )
  })
})

describe('llm connections', () => {
  const draft = (patch: Partial<LlmConnectionDraft> = {}): LlmConnectionDraft => ({
    name: '',
    provider: 'openai',
    model: '',
    baseUrl: '',
    temperature: null,
    maxTokens: null,
    contextWindow: null,
    ...patch
  })

  test('starts empty and asks for a connection before a scan', async () => {
    const db = openDatabase(':memory:')
    const h = handlers(undefined, fakeSecrets(), db)
    expect(await h['llm.overview']()).toMatchObject({ connections: [], roles: { planner: [], worker: [], retest: [] } })
    expect((await h['llm.overview']()).providers).toContain('openai-compatible')
    const saved = {
      ANTHROPIC_API_KEY: process.env.ANTHROPIC_API_KEY,
      OPENAI_API_KEY: process.env.OPENAI_API_KEY,
      GEMINI_API_KEY: process.env.GEMINI_API_KEY
    }
    for (const k of Object.keys(saved)) delete process.env[k]
    try {
      await expect(resolveScanModels(db, fakeSecrets())).rejects.toThrow(/No model connection/)
    } finally {
      for (const [k, v] of Object.entries(saved)) if (v !== undefined) process.env[k] = v
    }
  })

  test('the first connection takes both roles and keeps its key encrypted', async () => {
    const db = openDatabase(':memory:')
    const h = handlers(undefined, fakeSecrets(), db)
    const model = (await h['llm.models']({ provider: 'openai' }))[0]
    expect(model).toMatchObject({ id: expect.any(String), contextWindow: expect.any(Number) })
    const saved = await h['llm.save'](draft({ model: model?.id ?? '', apiKey: '  sk-abcdef1234  ', temperature: 0.2 }))
    const [connection] = saved.connections
    expect(connection).toMatchObject({ provider: 'openai', name: model?.id, keySource: 'stored', keyHint: '1234' })
    expect(saved.roles).toEqual({ planner: [connection?.id], worker: [connection?.id], retest: [] })
    const raw = db.prepare('SELECT api_key FROM llm_connection').get() as { api_key: string }
    expect(raw.api_key).not.toContain('sk-abcdef1234')
    const models = await resolveScanModels(db, fakeSecrets())
    expect(models.worker).toMatchObject({ apiKey: 'sk-abcdef1234', temperature: 0.2 })
    expect(models.worker.model.id).toBe(model?.id)
  })

  test('planner and worker can use different connections', async () => {
    const db = openDatabase(':memory:')
    const h = handlers(undefined, fakeSecrets(), db)
    await h['llm.save'](draft({ name: 'big', apiKey: 'sk-1' }))
    const two = await h['llm.save'](
      draft({
        name: 'local',
        provider: 'openai-compatible',
        model: 'qwen',
        baseUrl: 'http://127.0.0.1:11434/v1/',
        maxTokens: 2048,
        contextWindow: 32768
      })
    )
    const [big, local] = two.connections
    expect(local).toMatchObject({ baseUrl: 'http://127.0.0.1:11434/v1', keySource: null })
    await h['llm.setRoles']({ planner: [big?.id ?? 0], worker: [local?.id ?? 0, big?.id ?? 0], retest: [] })
    const models = await resolveScanModels(db, fakeSecrets())
    expect(models.planner.model.provider).toBe('openai')
    expect(models.worker.model).toMatchObject({ id: 'qwen', maxTokens: 2048, contextWindow: 32768 })
    expect(models.worker.apiKey).toBe('not-needed')
    expect(models.worker.fallbacks?.map((f) => f.model.provider)).toEqual(['openai'])
    expect(models.retest.model.id).toBe('qwen')

    const removed = await h['llm.remove']({ id: local?.id ?? 0 })
    expect(removed.roles).toEqual({ planner: [big?.id], worker: [big?.id], retest: [] })
    expect((await resolveScanModels(db, fakeSecrets())).worker.model.provider).toBe('openai')
  })

  test('editing keeps the key unless the provider changes, and the key can be deleted', async () => {
    const h = handlers()
    const first = await h['llm.save'](draft({ apiKey: 'sk-abcdef1234' }))
    const id = first.connections[0]?.id ?? 0
    const renamed = await h['llm.save'](draft({ id, name: 'renamed' }))
    expect(renamed.connections[0]).toMatchObject({ name: 'renamed', keySource: 'stored' })
    const moved = await h['llm.save'](draft({ id, provider: 'anthropic' }))
    expect(moved.connections[0]?.keySource).not.toBe('stored')
    await h['llm.save'](draft({ id, provider: 'anthropic', apiKey: 'sk-ant-123456789' }))
    expect((await h['llm.clearKey']({ id })).connections[0]?.keyHint).toBeNull()
  })

  test('rejects bad drafts with coded errors', async () => {
    const h = handlers()
    await expect(h['llm.save'](draft({ model: 'nope' }))).rejects.toThrow(/unknown model/i)
    await expect(h['llm.save'](draft({ provider: 'nope' }))).rejects.toThrow(/unknown provider/i)
    await expect(h['llm.save'](draft({ temperature: 3 }))).rejects.toThrow(/from 0 to 2/)
    await expect(h['llm.save'](draft({ maxTokens: 0 }))).rejects.toThrow(/Max output tokens/)
    const custom = (patch: Partial<LlmConnectionDraft>) =>
      draft({ provider: 'openai-compatible', model: 'm', ...patch })
    await expect(h['llm.save'](custom({ baseUrl: 'ftp://x' }))).rejects.toThrow(/http:\/\/ or https:\/\//)
    await expect(h['llm.save'](custom({ baseUrl: 'not a url' }))).rejects.toThrow(/not a valid URL/)
    await expect(h['llm.save'](custom({ baseUrl: 'http://x', model: '  ' }))).rejects.toThrow(/model name is empty/)
    await expect(h['llm.save'](custom({ baseUrl: 'http://user:pw@x/v1' }))).rejects.toThrow(/user name or password/)
    await expect(h['llm.setRoles']({ planner: [99], worker: [], retest: [] })).rejects.toThrow(/does not exist/)
    await expect(h['llm.setRoles']({ planner: [1, 1], worker: [], retest: [] })).rejects.toThrow(/three different/)
    await expect(h['llm.setRoles']({ planner: 1 as never, worker: [], retest: [] })).rejects.toThrow(/three different/)
    await expect(
      handlers(undefined, fakeSecrets('unavailable'))['llm.save'](draft({ apiKey: 'sk-1' }))
    ).rejects.toThrow(/cannot encrypt/)
  })

  test('loads the model list from an OpenAI-compatible server with the typed key', async () => {
    const seen: { url: string; auth: string | null }[] = []
    const fake = (async (url: string, init?: RequestInit) => {
      seen.push({ url, auth: new Headers(init?.headers).get('authorization') })
      return new Response(
        JSON.stringify({ data: [{ id: 'b-model', context_length: 8192 }, { id: 'a-model' }, { id: 'a-model' }] })
      )
    }) as typeof fetch
    const h = handlers(fake)
    const models = await h['llm.models']({
      provider: 'openai-compatible',
      baseUrl: 'http://127.0.0.1:1234/v1',
      apiKey: 'sk-local'
    })
    expect(models.map((m) => [m.id, m.contextWindow])).toEqual([
      ['a-model', null],
      ['b-model', 8192]
    ])
    expect(seen).toEqual([{ url: 'http://127.0.0.1:1234/v1/models', auth: 'Bearer sk-local' }])
  })

  test('never sends a saved key to a base URL it was not saved for', async () => {
    const seen: (string | null)[] = []
    const fake = (async (_url: string, init?: RequestInit) => {
      seen.push(new Headers(init?.headers).get('authorization'))
      return new Response(JSON.stringify({ data: [] }))
    }) as typeof fetch
    const h = handlers(fake)
    const custom = draft({
      provider: 'openai-compatible',
      model: 'm',
      baseUrl: 'https://llm.example.com/v1',
      apiKey: 'sk-saved'
    })
    const id = (await h['llm.save'](custom)).connections[0]?.id ?? 0
    await h['llm.models']({ provider: 'openai-compatible', baseUrl: 'https://llm.example.com/v1/', connectionId: id })
    await h['llm.models']({ provider: 'openai-compatible', baseUrl: 'https://other.example.com/v1', connectionId: id })
    expect(seen).toEqual(['Bearer sk-saved', null])
    const moved = await h['llm.save']({ ...custom, id, apiKey: undefined, baseUrl: 'https://other.example.com/v1' })
    expect(moved.connections[0]?.keySource).toBeNull()
  })

  test('refuses a model list that is too large', async () => {
    const huge = (async () => new Response('x'.repeat(2_000_001))) as unknown as typeof fetch
    await expect(
      handlers(huge)['llm.models']({ provider: 'openai-compatible', baseUrl: 'http://127.0.0.1:1/v1' })
    ).rejects.toThrow(/too large/)
  })

  test('without any connection a scan falls back to a provider key in the environment', async () => {
    const db = openDatabase(':memory:')
    handlers(undefined, fakeSecrets(), db)
    const before = process.env.ANTHROPIC_API_KEY
    process.env.ANTHROPIC_API_KEY = 'sk-env'
    try {
      const models = await resolveScanModels(db, fakeSecrets())
      expect(models.planner).toMatchObject({ apiKey: 'sk-env', model: { provider: 'anthropic' } })
    } finally {
      if (before === undefined) delete process.env.ANTHROPIC_API_KEY
      else process.env.ANTHROPIC_API_KEY = before
    }
  })

  test('explains why the model list could not be loaded', async () => {
    const down = (async () => new Response('nope', { status: 401 })) as unknown as typeof fetch
    await expect(
      handlers(down)['llm.models']({ provider: 'openai-compatible', baseUrl: 'http://127.0.0.1:1/v1' })
    ).rejects.toThrow(/Could not load the model list: HTTP 401/)
    const garbage = (async () => new Response('{"oops":1}')) as unknown as typeof fetch
    await expect(
      handlers(garbage)['llm.models']({ provider: 'openai-compatible', baseUrl: 'http://127.0.0.1:1/v1' })
    ).rejects.toThrow(/no data list/)
  })

  test('a test reports what is missing before calling the model', async () => {
    const h = handlers()
    const result = await h['llm.test'](draft({ provider: 'openai-compatible', model: 'm', baseUrl: 'ftp://x' }))
    expect(result).toEqual({ reply: { ok: false, error: message('llm.base_url_protocol') }, tools: null })
  })

  test('asks for the key again when the stored one cannot be decrypted', async () => {
    const db = openDatabase(':memory:')
    const h = handlers(undefined, fakeSecrets(), db)
    await h['llm.save'](draft({ apiKey: 'sk-1' }))
    db.prepare("UPDATE llm_connection SET api_key = 'garbage'").run()
    await expect(resolveScanModels(db, fakeSecrets())).rejects.toThrow(/cannot be decrypted/)
  })

  test('stores the key again when safeStorage asks for it', async () => {
    const db = openDatabase(':memory:')
    const secrets = fakeSecrets()
    const h = handlers(undefined, secrets, db)
    await h['llm.save'](draft({ apiKey: 'sk-old-format' }))
    let written = 0
    const counting: Secrets = {
      ...secrets,
      decrypt: async (text) => ({ ...(await secrets.decrypt(text)), reencrypt: true }),
      encrypt: async (text) => {
        written += 1
        return secrets.encrypt(text)
      }
    }
    expect((await resolveScanModels(db, counting)).worker.apiKey).toBe('sk-old-format')
    expect(written).toBe(1)
  })

  test('does not ask to re-enter a key when the main process is slow', async () => {
    const db = openDatabase(':memory:')
    const h = handlers(undefined, fakeSecrets(), db)
    await h['llm.save'](draft({ apiKey: 'sk-1' }))
    const slow: Secrets = {
      ...fakeSecrets(),
      decrypt: async () => {
        throw new SecretTimeoutError(message('secrets.timeout'))
      }
    }
    await expect(resolveScanModels(db, slow)).rejects.toThrow(/did not answer in time/)
  })
})
