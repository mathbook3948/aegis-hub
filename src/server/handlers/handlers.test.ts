import { describe, expect, test } from 'vitest'
import { handlers } from './index'

describe('handlers', () => {
  test('echo.say prefixes the text', async () => {
    expect(await handlers['echo.say']({ text: 'hello' })).toEqual({ text: 'server says: hello' })
  })

  test('system.ping answers pong with a numeric timestamp', async () => {
    const reply = await handlers['system.ping']()
    expect(reply.pong).toBe(true)
    expect(typeof reply.at).toBe('number')
  })

  test('system.info describes this process', async () => {
    const info = await handlers['system.info']()
    expect(info.pid).toBe(process.pid)
    expect(info.platform).toBe(process.platform)
  })
})
