import { describe, expect, test } from 'vitest'
import { InvalidTargetError, normalizeTarget } from './host'

describe('normalizeTarget', () => {
  test('keeps an http or https url and scopes it to its origin', () => {
    expect(normalizeTarget('url', ' https://Example.COM/app?x=1 ')).toEqual({
      value: 'https://example.com/app?x=1',
      host: 'example.com',
      scope: { kind: 'origin', host: 'example.com', origin: 'https://example.com', port: 443 }
    })
    expect(normalizeTarget('url', 'http://example.com:8081/').scope).toEqual({
      kind: 'origin',
      host: 'example.com',
      origin: 'http://example.com:8081',
      port: 8081
    })
    expect(normalizeTarget('url', 'http://example.com/').scope).toMatchObject({
      origin: 'http://example.com',
      port: 80
    })
  })

  test('accepts a bare host name or IP address and scopes it to the whole host', () => {
    expect(normalizeTarget('host', 'Api.Example.com')).toEqual({
      value: 'api.example.com',
      host: 'api.example.com',
      scope: { kind: 'host', host: 'api.example.com' }
    })
    expect(normalizeTarget('host', '10.0.0.5').host).toBe('10.0.0.5')
    expect(normalizeTarget('host', '::1').host).toBe('[::1]')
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
