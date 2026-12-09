import { describe, expect, test } from 'vitest'
import { InvalidTargetError, normalizeTarget } from './host'

describe('normalizeTarget', () => {
  test('keeps an http or https url and takes its host name', () => {
    expect(normalizeTarget('url', ' https://Example.COM/app?x=1 ')).toEqual({
      value: 'https://example.com/app?x=1',
      host: 'example.com'
    })
  })

  test('accepts a bare host name or IP address', () => {
    expect(normalizeTarget('host', 'Api.Example.com')).toEqual({ value: 'api.example.com', host: 'api.example.com' })
    expect(normalizeTarget('host', '10.0.0.5')).toEqual({ value: '10.0.0.5', host: '10.0.0.5' })
    expect(normalizeTarget('host', '::1')).toEqual({ value: '[::1]', host: '[::1]' })
  })

  test.each([
    ['url', 'ftp://example.com/'],
    ['url', 'https://user:pw@example.com/'],
    ['url', 'not a url'],
    ['host', 'example.com/path'],
    ['host', 'example.com:8080'],
    ['host', 'https://example.com'],
    ['host', 'a b'],
    ['host', '']
  ] as const)('rejects %s %j', (kind, value) => {
    expect(() => normalizeTarget(kind, value)).toThrow(InvalidTargetError)
  })
})
