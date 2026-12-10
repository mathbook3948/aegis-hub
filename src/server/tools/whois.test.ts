import { describe, expect, test } from 'vitest'
import { Guard, type Clock } from '../guard/guard'
import { whois, whoisText } from './whois'
import type { Fetch } from './curl'

const instant: Clock = { now: () => 0, sleep: async () => undefined }

function guard(host: string): Guard {
  return new Guard({ scope: { kind: 'host', host }, ratePerMin: 600, allowWriteMethods: false }, instant)
}

const record = {
  ldhName: 'EXAMPLE.COM',
  status: ['client transfer prohibited'],
  events: [
    { eventAction: 'registration', eventDate: '1995-08-14T04:00:00Z' },
    { eventAction: 'expiration', eventDate: '2027-08-13T04:00:00Z' }
  ],
  nameservers: [{ ldhName: 'A.IANA-SERVERS.NET' }],
  entities: [
    {
      roles: ['registrar'],
      vcardArray: ['vcard', [['fn', {}, 'text', 'RESERVED-Internet Assigned Numbers Authority']]]
    }
  ]
}

function fakeRdap(urls: string[]): Fetch {
  return (async (url: string) => {
    urls.push(url)
    if (url.endsWith('/domain/example.com')) return new Response(JSON.stringify(record), { status: 200 })
    return new Response('{"errorCode":404}', { status: 404 })
  }) as Fetch
}

describe('whois', () => {
  test('walks up from the target host to the registered domain', async () => {
    const urls: string[] = []
    const result = await whois(guard('api.app.example.com'), fakeRdap(urls))
    expect(urls).toEqual([
      'https://rdap.org/domain/api.app.example.com',
      'https://rdap.org/domain/app.example.com',
      'https://rdap.org/domain/example.com'
    ])
    expect(result.status).toBe(200)
    const text = whoisText(result)
    expect(text).toContain('name: EXAMPLE.COM')
    expect(text).toContain('expiration: 2027-08-13T04:00:00Z')
    expect(text).toContain('nameservers: A.IANA-SERVERS.NET')
    expect(text).toContain('registrar: RESERVED-Internet Assigned Numbers Authority')
  })

  test('looks up an IP address target as a network', async () => {
    const urls: string[] = []
    await whois(guard('203.0.113.7'), fakeRdap(urls))
    expect(urls).toEqual(['https://rdap.org/ip/203.0.113.7'])
  })

  test('refuses a single label host', async () => {
    await expect(whois(guard('localhost'), fakeRdap([]))).rejects.toThrow()
  })
})
