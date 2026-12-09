import { afterEach, describe, expect, test } from 'vitest'
import { openDatabase, type AegisDb } from '../db'
import { ScanRunner } from '../scan/runner'
import { createHandlers } from './index'

const dbs: AegisDb[] = []

function handlers(fetchImpl?: typeof fetch) {
  const db = openDatabase(':memory:')
  dbs.push(db)
  const runner = new ScanRunner(db, {
    resolveLlm: () => {
      throw new Error('no llm in this test')
    },
    onUpdate: () => undefined
  })
  return createHandlers(db, runner, fetchImpl)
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
      resolveLlm: () => {
        throw new Error('no llm in this test')
      },
      onUpdate: () => undefined
    })
    const h = createHandlers(db, runner)
    const target = await h['target.create']({ kind: 'host', value: 'app.example.com', ownerConfirmed: true })
    runner.store.markRunning(runner.store.createScan(target.id).id)
    await expect(h['target.remove']({ id: target.id })).rejects.toThrow(/cancel the running scan/)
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

  test('refuses an unknown model', async () => {
    await expect(handlers()['llm.set']({ provider: 'anthropic', model: 'nope' })).rejects.toThrow(/unknown model/)
  })
})
