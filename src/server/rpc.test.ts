import { EventEmitter } from 'node:events'
import type { MessagePortMain } from 'electron'
import { describe, expect, test } from 'vitest'
import type { ServerMessage } from '@shared/protocol'
import { attachClient, broadcast, type HandlerMap } from './rpc'

class FakePort extends EventEmitter {
  posted: ServerMessage[] = []
  start(): void {}
  postMessage(msg: ServerMessage): void {
    this.posted.push(msg)
    this.emit('posted')
  }
}

let nextClientId = 1

function connect(handlers: Partial<HandlerMap>): FakePort {
  const port = new FakePort()
  attachClient(nextClientId++, port as unknown as MessagePortMain, handlers as HandlerMap)
  return port
}

function send(port: FakePort, data: unknown): void {
  port.emit('message', { data })
}

function nextReply(port: FakePort): Promise<ServerMessage> {
  return new Promise((resolve) => port.once('posted', () => resolve(port.posted.at(-1)!)))
}

async function call(port: FakePort, id: number, method: string, params?: unknown): Promise<ServerMessage> {
  const reply = nextReply(port)
  send(port, { kind: 'request', id, method, params })
  return reply
}

const handlers: Partial<HandlerMap> = {
  'echo.say': async ({ text }) => ({ text: `got ${text}` }),
  'system.ping': () => {
    throw new Error('ping exploded')
  }
}

describe('attachClient', () => {
  test('a known method resolves with the result under the request id', async () => {
    const port = connect(handlers)
    expect(await call(port, 7, 'echo.say', { text: 'hi' })).toEqual({
      kind: 'response',
      id: 7,
      ok: true,
      result: { text: 'got hi' }
    })
  })

  test('an unknown method fails with a coded error under the request id', async () => {
    const port = connect(handlers)
    const reply = await call(port, 3, 'no.such')
    expect(reply).toMatchObject({
      kind: 'response',
      id: 3,
      ok: false,
      error: { code: 'error.unknown_method', params: { method: 'no.such' } }
    })
  })

  test('a throwing handler fails with a coded error and no result', async () => {
    const port = connect(handlers)
    const reply = await call(port, 4, 'system.ping')
    expect(reply).toMatchObject({
      kind: 'response',
      id: 4,
      ok: false,
      error: { code: 'error.unexpected', params: {} }
    })
    expect(reply).not.toHaveProperty('result')
    expect(JSON.stringify(reply), 'the raw exception text stays in the server log').not.toContain('ping exploded')
  })

  test('messages that are not requests get no reply', async () => {
    const port = connect(handlers)
    send(port, { kind: 'event', event: 'x', payload: 1 })
    send(port, { kind: 'response', id: 1, ok: true })
    send(port, undefined)
    send(port, 'junk')
    const reply = await call(port, 9, 'echo.say', { text: 'after' })
    expect(port.posted, 'only the real request was answered').toEqual([reply])
  })
})

describe('broadcast', () => {
  test('reaches every attached client', () => {
    const a = connect(handlers)
    const b = connect(handlers)
    broadcast('system.heartbeat', { at: 123 })
    const event = { kind: 'event', event: 'system.heartbeat', payload: { at: 123 } }
    expect(a.posted).toEqual([event])
    expect(b.posted).toEqual([event])
  })

  test('stops reaching a client once its port closes', () => {
    const gone = connect(handlers)
    const stays = connect(handlers)
    gone.emit('close')
    broadcast('system.heartbeat', { at: 1 })
    expect(gone.posted, 'closed client got nothing').toEqual([])
    expect(stays.posted).toHaveLength(1)
  })
})
