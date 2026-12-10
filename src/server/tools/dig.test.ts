import { describe, expect, test } from 'vitest'
import { Guard, type Clock } from '../guard/guard'
import { dig, type DnsLookup, type DnsType } from './dig'

const instant: Clock = { now: () => 0, sleep: async () => undefined }

function guard(host: string): Guard {
  return new Guard({ scope: { kind: 'host', host }, ratePerMin: 600, allowWriteMethods: false }, instant)
}

function fakeLookup(calls: [string, DnsType][]): DnsLookup {
  return async (name, type) => {
    calls.push([name, type])
    if (type === 'A') return ['203.0.113.7']
    if (type === 'MX') return [{ exchange: 'mx.example.com', priority: 10 }]
    throw Object.assign(new Error('queryAaaa ENODATA'), { code: 'ENODATA' })
  }
}

describe('dig', () => {
  test('looks up the requested record types of the target host only', async () => {
    const calls: [string, DnsType][] = []
    const result = await dig({ types: ['A', 'MX', 'AAAA'] }, guard('app.example.com'), fakeLookup(calls))
    expect(calls.map(([name]) => name)).toEqual(['app.example.com', 'app.example.com', 'app.example.com'])
    expect(result.answers).toEqual([
      { type: 'A', records: ['203.0.113.7'] },
      { type: 'MX', records: [{ exchange: 'mx.example.com', priority: 10 }] },
      { type: 'AAAA', error: 'ENODATA' }
    ])
  })

  test('asks for the common record types of a name and PTR of an address by default', async () => {
    const names: [string, DnsType][] = []
    await dig({}, guard('app.example.com'), fakeLookup(names))
    expect(names.map(([, type]) => type)).toEqual(['A', 'AAAA', 'CNAME', 'MX', 'TXT', 'NS', 'SOA', 'CAA'])
    const addresses: [string, DnsType][] = []
    await dig({}, guard('[2001:db8::1]'), fakeLookup(addresses))
    expect(addresses).toEqual([['2001:db8::1', 'PTR']])
  })

  test('counts one call as one request', async () => {
    const g = guard('app.example.com')
    await dig({ types: ['A', 'MX'] }, g, fakeLookup([]))
    expect(g.requestsUsed).toBe(1)
  })
})
