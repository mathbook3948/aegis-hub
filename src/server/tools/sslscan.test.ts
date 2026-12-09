import { describe, expect, test } from 'vitest'
import { Guard, GuardError, type Clock } from '../guard/guard'
import { sslscan, type Handshake, type TlsProbe, type TlsProbeInput } from './sslscan'

const instant: Clock = { now: () => 0, sleep: async () => undefined }

function guard(host = 'app.example.com', maxRequests = 10): Guard {
  return new Guard({ host, ratePerMin: 600, maxRequests, allowWriteMethods: false }, instant)
}

const handshake: Handshake = {
  protocol: 'TLSv1.3',
  cipher: 'TLS_AES_256_GCM_SHA384',
  authorized: false,
  authorizationError: 'DEPTH_ZERO_SELF_SIGNED_CERT',
  certificate: null
}

function fakeProbe(supported: string[], calls: TlsProbeInput[] = []): TlsProbe {
  return async (input) => {
    calls.push(input)
    if (input.version && !supported.includes(input.version)) throw new Error('no protocols available')
    return { ...handshake, protocol: input.version ?? 'TLSv1.3' }
  }
}

describe('sslscan', () => {
  test('reports the default handshake and each supported protocol version', async () => {
    const calls: TlsProbeInput[] = []
    const result = await sslscan({}, guard(), fakeProbe(['TLSv1', 'TLSv1.2', 'TLSv1.3'], calls))
    expect(result.handshake?.authorizationError).toBe('DEPTH_ZERO_SELF_SIGNED_CERT')
    expect(result.versions).toEqual({ TLSv1: true, 'TLSv1.1': false, 'TLSv1.2': true, 'TLSv1.3': true })
    expect(calls.every((c) => c.host === 'app.example.com' && c.port === 443)).toBe(true)
    expect(calls[0].servername).toBe('app.example.com')
  })

  test('sends no SNI for an IP address host', async () => {
    const calls: TlsProbeInput[] = []
    await sslscan({ port: 8443 }, guard('[::1]'), fakeProbe([], calls))
    expect(calls[0]).toMatchObject({ host: '::1', port: 8443, servername: undefined })
  })

  test('a port without TLS gives an error and no version probes', async () => {
    let count = 0
    const probe: TlsProbe = async () => {
      count += 1
      throw new Error('wrong version number')
    }
    const result = await sslscan({ port: 80 }, guard(), probe)
    expect(result).toMatchObject({ handshake: null, error: 'wrong version number', versions: {} })
    expect(count).toBe(1)
  })

  test('every handshake spends one request from the budget', async () => {
    await expect(sslscan({}, guard('app.example.com', 3), fakeProbe(['TLSv1.3']))).rejects.toThrow(/budget of 3/)
  })

  test('refuses an invalid port', async () => {
    await expect(sslscan({ port: 0 }, guard(), fakeProbe([]))).rejects.toBeInstanceOf(GuardError)
  })
})
