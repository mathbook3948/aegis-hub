import { isIP } from 'node:net'
import { connect, type PeerCertificate, type SecureVersion } from 'node:tls'
import { BudgetExhaustedError, GuardError, type Guard } from '../guard/guard'
import { socketHost } from './nmap'
import { message } from '@shared/i18n/messages'

export const TLS_VERSIONS: SecureVersion[] = ['TLSv1', 'TLSv1.1', 'TLSv1.2', 'TLSv1.3']

export interface Certificate {
  subject: string
  issuer: string
  validFrom: string
  validTo: string
  daysLeft: number
  altNames: string
  selfSigned: boolean
  bits: number | null
  fingerprint256: string
}

export interface Handshake {
  protocol: string | null
  cipher: string | null
  authorized: boolean
  authorizationError: string | null
  certificate: Certificate | null
}

export interface TlsProbeInput {
  host: string
  port: number
  servername: string | undefined
  version: SecureVersion | null
  timeoutMs: number
  signal?: AbortSignal
}

export type TlsProbe = (input: TlsProbeInput) => Promise<Handshake>

export interface SslscanInput {
  port?: number
}

export interface VersionResult {
  supported: boolean
  error: string | null
}

export interface SslscanResult {
  host: string
  port: number
  handshake: Handshake | null
  error: string | null
  versions: Record<string, VersionResult>
  stoppedEarly: string | null
  budgetExhausted: boolean
  durationMs: number
}

const LEGACY_CIPHERS = process.versions.openssl === '0.0.0' ? {} : { ciphers: 'DEFAULT@SECLEVEL=0' }

const TIMEOUT_MS = 8000

export async function sslscan(
  input: SslscanInput,
  guard: Guard,
  probe: TlsProbe = tlsProbe,
  signal?: AbortSignal
): Promise<SslscanResult> {
  const started = Date.now()
  const port = input.port ?? 443
  if (!Number.isInteger(port) || port < 1 || port > 65_535) throw new GuardError(message('guard.bad_port', { port }))
  const host = socketHost(guard.policy.host)
  const servername = isIP(host) ? undefined : host
  const base = { host, port, servername, timeoutMs: TIMEOUT_MS, signal }

  await guard.acquire(signal)
  let handshake: Handshake | null = null
  let error: string | null = null
  try {
    handshake = await probe({ ...base, version: null })
  } catch (e) {
    signal?.throwIfAborted()
    error = e instanceof Error ? e.message : String(e)
  }
  const versions: Record<string, VersionResult> = {}
  let stoppedEarly: string | null = null
  let budgetExhausted = false
  if (handshake) {
    for (const version of TLS_VERSIONS) {
      try {
        await guard.acquire(signal)
      } catch (e) {
        if (!(e instanceof BudgetExhaustedError)) throw e
        stoppedEarly = e.message
        budgetExhausted = true
        break
      }
      try {
        const negotiated = (await probe({ ...base, version })).protocol
        versions[version] = { supported: negotiated === version, error: null }
      } catch (e) {
        signal?.throwIfAborted()
        versions[version] = { supported: false, error: (e instanceof Error ? e.message : String(e)).trim() }
      }
    }
  }
  return {
    host: guard.policy.host,
    port,
    handshake,
    error,
    versions,
    stoppedEarly,
    budgetExhausted,
    durationMs: Date.now() - started
  }
}

export const tlsProbe: TlsProbe = ({ host, port, servername, version, timeoutMs, signal }) =>
  new Promise((resolve, reject) => {
    signal?.throwIfAborted()
    const socket = connect({
      host,
      port,
      servername,
      rejectUnauthorized: false,
      ...(version ? { minVersion: version, maxVersion: version, ...LEGACY_CIPHERS } : {})
    })
    const finish = (outcome: () => void) => {
      clearTimeout(timer)
      signal?.removeEventListener('abort', onAbort)
      socket.destroy()
      outcome()
    }
    const onAbort = () => finish(() => reject(signal?.reason))
    const timer = setTimeout(
      () => finish(() => reject(new Error(`no TLS handshake within ${timeoutMs} ms`))),
      timeoutMs
    )
    signal?.addEventListener('abort', onAbort, { once: true })
    socket.once('secureConnect', () => {
      const cert = socket.getPeerCertificate()
      const authorizationError = socket.authorizationError
      const handshake: Handshake = {
        protocol: socket.getProtocol(),
        cipher: socket.getCipher()?.name ?? null,
        authorized: socket.authorized,
        authorizationError: authorizationError ? String(authorizationError) : null,
        certificate: cert && cert.subject ? describe(cert) : null
      }
      finish(() => resolve(handshake))
    })
    socket.once('error', (error) => finish(() => reject(error)))
  })

function describe(cert: PeerCertificate): Certificate {
  const name = (part: object) =>
    Object.entries(part)
      .map(([k, v]: [string, unknown]) => `${k}=${Array.isArray(v) ? v.join('+') : String(v)}`)
      .join(', ')
  const subject = name(cert.subject)
  const issuer = name(cert.issuer)
  return {
    subject,
    issuer,
    validFrom: cert.valid_from,
    validTo: cert.valid_to,
    daysLeft: Math.floor((Date.parse(cert.valid_to) - Date.now()) / 86_400_000),
    altNames: cert.subjectaltname ?? '',
    selfSigned: subject === issuer,
    bits: typeof cert.bits === 'number' ? cert.bits : null,
    fingerprint256: cert.fingerprint256
  }
}
