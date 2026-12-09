import { afterEach, describe, expect, test } from 'vitest'
import { openDatabase, type AegisDb } from '../db'
import type { KeyStorage } from '@shared/protocol'
import { resolveLlm } from '../llm'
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
    runner.store.markRunning(runner.store.createScan(target.id).id)
    await expect(h['target.remove']({ id: target.id })).rejects.toThrow(/cancel the running scan/i)
    expect(await h['target.list']()).toHaveLength(1)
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

describe('llm settings', () => {
  test('defaults to an anthropic model and stores a choice', async () => {
    const h = handlers()
    const initial = await h['llm.get']({})
    expect(initial.provider).toBe('anthropic')
    expect(initial.models.some((m) => m.id === initial.model)).toBe(true)
    const other = (await h['llm.get']({ provider: 'openai' })).models[0].id
    expect(await h['llm.set']({ provider: 'openai', model: other })).toMatchObject({ provider: 'openai', model: other })
    expect(await h['llm.get']({})).toMatchObject({ provider: 'openai', model: other })
  })

  test('picks a current model by default and lists newer models first', async () => {
    const openai = await handlers()['llm.get']({ provider: 'openai' })
    expect(openai.model).toBe('gpt-5.5')
    const ids = openai.models.map((m) => m.id)
    expect(ids.indexOf('gpt-5.5')).toBeLessThan(ids.indexOf('gpt-4'))
  })

  test('shows only the last four characters of a stored key', async () => {
    const h = handlers()
    expect((await h['llm.setKey']({ provider: 'openai', apiKey: 'sk-abcdef1234' })).keyHint).toBe('1234')
    expect((await h['llm.clearKey']({ provider: 'openai' })).keyHint).toBeNull()
  })

  test('shows no hint for a key too short to hide', async () => {
    const h = handlers()
    await h['llm.setKey']({ provider: 'openai', apiKey: 'sk-abcdef1234' })
    const short = await h['llm.setKey']({ provider: 'openai', apiKey: 'abc12345' })
    expect(short).toMatchObject({ keySource: 'stored', keyHint: null })
  })

  test('reports a connection check that cannot start instead of throwing', async () => {
    const h = handlers()
    expect(await h['llm.check']({ provider: 'openai', model: 'no-such-model', apiKey: 'sk-1' })).toEqual({
      ok: false,
      error: { code: 'llm.unknown_model', params: { provider: 'openai', model: 'no-such-model' } }
    })
    expect(await h['llm.check']({ provider: 'openai-compatible', model: 'm', baseUrl: 'ftp://x' })).toMatchObject({
      ok: false
    })
  })

  test('runs an OpenAI-compatible server from a base URL and a model name', async () => {
    const db = openDatabase(':memory:')
    const secrets = fakeSecrets()
    const h = handlers(undefined, secrets, db)
    expect((await h['llm.get']({})).providers).toContain('openai-compatible')
    const saved = await h['llm.set']({
      provider: 'openai-compatible',
      model: ' qwen2.5-coder ',
      baseUrl: 'http://127.0.0.1:11434/v1/'
    })
    expect(saved).toMatchObject({
      provider: 'openai-compatible',
      model: 'qwen2.5-coder',
      baseUrl: 'http://127.0.0.1:11434/v1',
      models: []
    })
    const keyless = await resolveLlm(db, secrets)
    expect(keyless.model).toMatchObject({
      id: 'qwen2.5-coder',
      api: 'openai-completions',
      baseUrl: 'http://127.0.0.1:11434/v1'
    })
    expect(keyless.apiKey).toBe('not-needed')
    await h['llm.setKey']({ provider: 'openai-compatible', apiKey: 'sk-local' })
    expect((await resolveLlm(db, secrets)).apiKey).toBe('sk-local')
  })

  test('refuses an OpenAI-compatible setup without a usable URL or model', async () => {
    const h = handlers()
    await expect(h['llm.set']({ provider: 'openai-compatible', model: 'm', baseUrl: 'ftp://x' })).rejects.toThrow(
      /http/
    )
    await expect(h['llm.set']({ provider: 'openai-compatible', model: 'm', baseUrl: 'not a url' })).rejects.toThrow(
      /not a valid URL/
    )
    await expect(h['llm.set']({ provider: 'openai-compatible', model: '  ', baseUrl: 'http://x' })).rejects.toThrow(
      /model name is empty/
    )
    await expect(
      h['llm.set']({ provider: 'openai-compatible', model: 'm', baseUrl: 'http://user:pw@x/v1' })
    ).rejects.toThrow(/user name or password/)
    expect((await h['llm.get']({ provider: 'openai-compatible' })).baseUrl).toBe('')
  })

  test('stores an API key encrypted and never returns it', async () => {
    const db = openDatabase(':memory:')
    const secrets = fakeSecrets()
    const h = handlers(undefined, secrets, db)
    const stored = await h['llm.setKey']({ provider: 'anthropic', apiKey: '  sk-ant-secret  ' })
    expect(stored).toMatchObject({ provider: 'anthropic', apiKeyFound: true, keySource: 'stored', keyStorage: 'os' })
    expect(JSON.stringify(stored)).not.toContain('sk-ant-secret')
    const rows = db.prepare('SELECT value FROM setting').all() as { value: string }[]
    expect(rows.some((r) => r.value.includes('sk-ant-secret'))).toBe(false)
    expect((await resolveLlm(db, secrets)).apiKey).toBe('sk-ant-secret')
  })

  test('removes a stored key', async () => {
    const h = handlers()
    await h['llm.setKey']({ provider: 'openai', apiKey: 'sk-1' })
    const cleared = await h['llm.clearKey']({ provider: 'openai' })
    expect(cleared.keySource).not.toBe('stored')
  })

  test('refuses to store a key where nothing can encrypt it', async () => {
    await expect(
      handlers(undefined, fakeSecrets('unavailable'))['llm.setKey']({ provider: 'openai', apiKey: 'sk-1' })
    ).rejects.toThrow(/cannot encrypt/)
  })

  test('refuses an empty key and an unknown provider', async () => {
    const h = handlers()
    await expect(h['llm.setKey']({ provider: 'openai', apiKey: '   ' })).rejects.toThrow(/empty/)
    await expect(h['llm.setKey']({ provider: 'nope', apiKey: 'sk-1' })).rejects.toThrow(/unknown provider/i)
  })

  test('asks for the key again when the stored one cannot be decrypted', async () => {
    const db = openDatabase(':memory:')
    handlers(undefined, fakeSecrets(), db)
    db.prepare("INSERT INTO setting (key, value) VALUES ('llm.key.anthropic', 'garbage')").run()
    await expect(resolveLlm(db, fakeSecrets())).rejects.toThrow(/cannot be decrypted/)
  })

  test('stores the key again when safeStorage asks for it', async () => {
    const db = openDatabase(':memory:')
    const secrets = fakeSecrets()
    const h = handlers(undefined, secrets, db)
    await h['llm.setKey']({ provider: 'anthropic', apiKey: 'sk-old-format' })
    let written = 0
    const counting: Secrets = {
      ...secrets,
      decrypt: async (text) => ({ ...(await secrets.decrypt(text)), reencrypt: true }),
      encrypt: async (text) => {
        written += 1
        return secrets.encrypt(text)
      }
    }
    expect((await resolveLlm(db, counting)).apiKey).toBe('sk-old-format')
    expect(written).toBe(1)
  })

  test('does not ask to re-enter a key when the main process is slow', async () => {
    const db = openDatabase(':memory:')
    handlers(undefined, fakeSecrets(), db)
    db.prepare("INSERT INTO setting (key, value) VALUES ('llm.key.anthropic', 'enc:x')").run()
    const slow: Secrets = {
      ...fakeSecrets(),
      decrypt: async () => {
        throw new SecretTimeoutError(message('secrets.timeout'))
      }
    }
    await expect(resolveLlm(db, slow)).rejects.toThrow(/did not answer in time/)
  })

  test('refuses an unknown model', async () => {
    await expect(handlers()['llm.set']({ provider: 'anthropic', model: 'nope' })).rejects.toThrow(/unknown model/i)
  })
})
