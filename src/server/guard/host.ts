import type { TargetKind } from '@shared/api'
import type { Scope } from '@shared/scope'
import { AppError } from '@shared/i18n/errors'
import { message } from '@shared/i18n/messages'

export class InvalidTargetError extends AppError {}

export interface NormalizedTarget {
  value: string
  host: string
  scope: Scope
}

const WEB_PROTOCOLS = new Set(['http:', 'https:'])

export function normalizeTarget(kind: TargetKind, raw: string): NormalizedTarget {
  const input = raw.trim()
  if (!input) throw new InvalidTargetError(message('target.empty'))
  return kind === 'url' ? normalizeUrl(input) : normalizeHost(input)
}

function normalizeUrl(input: string): NormalizedTarget {
  const url = parse(input)
  if (!url || !WEB_PROTOCOLS.has(url.protocol))
    throw new InvalidTargetError(message('target.bad_url', { value: input }))
  if (url.username || url.password) throw new InvalidTargetError(message('target.url_credentials'))
  const port = Number(url.port) || (url.protocol === 'https:' ? 443 : 80)
  return {
    value: url.href,
    host: url.hostname,
    scope: { kind: 'origin', host: url.hostname, origin: url.origin, port }
  }
}

function normalizeHost(raw: string): NormalizedTarget {
  const input = raw.includes(':') && !raw.startsWith('[') ? `[${raw}]` : raw
  const url = parse(`http://${input}`)
  const bare = input.toLowerCase().replace(/\.$/, '')
  if (!url || url.port || url.username || url.pathname !== '/' || url.search || url.hash) {
    throw new InvalidTargetError(message('target.bad_host', { value: input }))
  }
  if (url.hostname !== bare) {
    throw new InvalidTargetError(message('target.bad_host', { value: raw }))
  }
  return { value: url.hostname, host: url.hostname, scope: { kind: 'host', host: url.hostname } }
}

function parse(input: string): URL | null {
  try {
    return new URL(input)
  } catch {
    return null
  }
}
