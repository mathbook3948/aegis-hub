import { describe, expect, test } from 'vitest'
import { ActivityBoard, argsSummary } from './activity'

describe('ActivityBoard', () => {
  test('follows an agent from thinking to a tool call and back', () => {
    let tick = 0
    const board = new ActivityBoard(() => new Date(Date.UTC(2026, 0, 1, 0, 0, tick++)))
    const key = board.start(1, 'worker', 7, 'Recon')
    const observe = board.observe(1, key)
    observe({
      type: 'message_update',
      message: {
        role: 'assistant',
        content: [
          { type: 'thinking', thinking: 'Look at the root page first.' },
          { type: 'text', text: 'Fetching /' }
        ]
      }
    } as never)
    expect(board.list(1)[0]).toMatchObject({
      phase: 'thinking',
      thinking: 'Look at the root page first.',
      text: 'Fetching /'
    })
    observe({ type: 'tool_execution_start', toolCallId: 'a', toolName: 'nmap', args: { ports: [22, 443] } })
    expect(board.list(1)[0]).toMatchObject({ phase: 'tool', tool: 'nmap', detail: '{"ports":[22,443]}' })
    observe({ type: 'tool_execution_end', toolCallId: 'a', toolName: 'nmap', result: {}, isError: false })
    observe({ type: 'turn_end', message: {}, toolResults: [] } as never)
    expect(board.list(1)[0]).toMatchObject({ phase: 'thinking', tool: null, detail: null, turns: 1 })
    board.end(1, key)
    expect(board.list(1)).toEqual([])
  })

  test('reports every change so the app can push it right away', () => {
    const changes: number[] = []
    const board = new ActivityBoard(undefined, (scanId) => changes.push(scanId))
    const key = board.start(3, 'worker', 7, 'Recon')
    const observe = board.observe(3, key)
    for (const text of ['Look', 'Look at the root']) {
      observe({ type: 'message_update', message: { role: 'assistant', content: [{ type: 'text', text }] } } as never)
    }
    observe({ type: 'tool_execution_start', toolCallId: 'a', toolName: 'curl', args: { url: 'https://a/' } })
    observe({ type: 'tool_execution_end', toolCallId: 'a', toolName: 'curl', result: {}, isError: false })
    board.end(3, key)
    expect(changes).toEqual([3, 3, 3, 3, 3, 3])
  })

  test('keeps the whole streamed thinking instead of only its tail', () => {
    const board = new ActivityBoard()
    const key = board.start(1, 'worker', 7, 'Recon')
    const long = Array.from({ length: 200 }, (_, i) => `step ${i}`).join(' ')
    board.observe(
      1,
      key
    )({
      type: 'message_update',
      message: { role: 'assistant', content: [{ type: 'thinking', thinking: long }] }
    } as never)
    expect(board.list(1)[0]).toMatchObject({ thinking: long, text: '' })
  })

  test('drops the streamed text once the message is saved to the chat', () => {
    const saved: number[] = []
    const board = new ActivityBoard(undefined, undefined, (scanId) => saved.push(scanId))
    const key = board.start(1, 'worker', 7, 'Recon')
    const observe = board.observe(1, key)
    const message = {
      role: 'assistant',
      content: [
        { type: 'thinking', thinking: 'a' },
        { type: 'text', text: 'b' }
      ]
    }
    observe({ type: 'message_update', message } as never)
    observe({ type: 'message_end', message } as never)
    expect(board.list(1)[0]).toMatchObject({ thinking: '', text: '' })
    expect(saved).toEqual([1])
  })

  test('summarizes tool arguments by their url first', () => {
    expect(argsSummary({ url: 'https://a.example/x', method: 'GET' })).toBe('https://a.example/x')
    expect(argsSummary('plain')).toBeNull()
    expect(argsSummary({ body: 'x'.repeat(400) })?.length).toBe(160)
  })
})
