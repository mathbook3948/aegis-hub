import { describe, expect, test } from 'vitest'
import { forModel, grepOutput, LINE_CHARS, MODEL_OUTPUT_CHARS, outputLines, readOutput } from './tool-output'

const long = Array.from({ length: 5000 }, (_, i) => `line ${i + 1}`).join('\n')

describe('tool output', () => {
  test('splits lines longer than the line limit into numbered parts', () => {
    const lines = outputLines(`a\n${'x'.repeat(LINE_CHARS * 2 + 5)}\nb`)
    expect(lines.map((l) => l.length)).toEqual([1, LINE_CHARS, LINE_CHARS, 5, 1])
    expect(outputLines('')).toEqual([])
  })

  test('gives the model short output unchanged', () => {
    expect(forModel(7, 'HTTP 200\n\nok')).toBe('HTTP 200\n\nok')
  })

  test('cuts long output at a line and names the call to read on', () => {
    const text = forModel(7, long)
    expect(text.length).toBeLessThan(MODEL_OUTPUT_CHARS + 400)
    const shown = Number(/only lines 1-(\d+)/.exec(text)?.[1])
    expect(text).toContain(`line ${shown}\n`)
    expect(text).not.toContain(`line ${shown + 1}\n`)
    expect(text).toContain(`read_output(call_id=7, offset=${shown + 1})`)
    expect(text).toContain('grep_output(call_id=7')
  })

  test('reads a numbered range and says where to continue', () => {
    expect(readOutput(7, long, 4999, 10)).toBe('  4999\tline 4999\n  5000\tline 5000\n[end of call 7: 5000 lines]')
    expect(readOutput(7, long, 10, 2)).toBe(
      '    10\tline 10\n    11\tline 11\n[lines 10-11 of 5000. Continue with read_output(call_id=7, offset=12).]'
    )
    expect(readOutput(7, long, 6000)).toBe('(call 7 has 5000 lines; nothing at line 6000)')
  })

  test('keeps a large read inside the output budget', () => {
    const wide = Array.from({ length: 400 }, () => 'y'.repeat(1000)).join('\n')
    const text = readOutput(7, wide)
    expect(text.length).toBeLessThan(MODEL_OUTPUT_CHARS + 200)
    expect(text).toMatch(/Continue with read_output\(call_id=7, offset=\d+\)/)
  })

  test('greps with context, separators and paging', () => {
    const text = 'a\nkey=1\nb\nc\nd\nKEY=2\ne'
    expect(grepOutput(3, text, { pattern: 'key', ignoreCase: true, context: 1 })).toBe(
      [
        '     1-a',
        '     2:key=1',
        '     3-b',
        '--',
        '     5-d',
        '     6:KEY=2',
        '     7-e',
        '[2 matching lines in call 3; showing matches 1-2.]'
      ].join('\n')
    )
    expect(grepOutput(3, text, { pattern: 'key', ignoreCase: true, headLimit: 1 })).toBe(
      '     2:key=1\n[2 matching lines in call 3; showing matches 1-1. Page on with offset=1.]'
    )
    expect(grepOutput(3, text, { pattern: 'nothing' })).toBe('(no line of call 3 matches)')
  })

  test('refuses an invalid pattern', () => {
    expect(() => grepOutput(3, 'a', { pattern: '(' })).toThrow()
    expect(() => grepOutput(3, 'a', { pattern: '' })).toThrow()
  })
})
