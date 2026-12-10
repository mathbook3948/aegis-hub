import { describe, expect, test } from 'vitest'
import { AppError } from '@shared/i18n/errors'
import { jq, jsonPart } from './jq'

describe('jq', () => {
  test('runs a filter over JSON output', async () => {
    const output = JSON.stringify(
      {
        ports: [
          { port: 22, state: 'open' },
          { port: 80, state: 'closed' }
        ]
      },
      null,
      2
    )
    expect(await jq(output, '.ports[] | select(.state == "open") | .port', false)).toBe('22')
  })

  test('reads the body of a curl output', async () => {
    const output =
      'GET https://app.example.com/api\nHTTP 200\ncontent-type: application/json\n\n{"user":{"role":"admin"}}'
    expect(await jq(output, '.user.role', true)).toBe('admin')
  })

  test('reports jq errors and output without JSON', async () => {
    await expect(jq('{"a":1}', '.a | bogus(', false)).rejects.toThrow(AppError)
    await expect(jq('HTTP 200\n\nhello', '.', false)).rejects.toThrow(AppError)
    expect(jsonPart('HTTP 200\n\nhello')).toBeNull()
  })

  test('stops a filter that never ends', async () => {
    await expect(jq('{}', 'last(repeat(1))', false)).rejects.toThrow(AppError)
  }, 20_000)
})
