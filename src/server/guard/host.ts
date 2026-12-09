import type { TargetKind } from '@shared/api'

export class InvalidTargetError extends Error {}

export interface NormalizedTarget {
  value: string
  host: string
}

const WEB_PROTOCOLS = new Set(['http:', 'https:'])

export function normalizeTarget(kind: TargetKind, raw: string): NormalizedTarget {
  const input = raw.trim()
  if (!input) throw new InvalidTargetError('target value is empty')
  return kind === 'url' ? normalizeUrl(input) : normalizeHost(input)
}

function normalizeUrl(input: string): NormalizedTarget {
  const url = parse(input)
  if (!url || !WEB_PROTOCOLS.has(url.protocol)) throw new InvalidTargetError(`not an http or https url: ${input}`)
  if (url.username || url.password) throw new InvalidTargetError('a target url must not carry credentials')
  return { value: url.href, host: url.hostname }
}

function normalizeHost(raw: string): NormalizedTarget {
  const input = raw.includes(':') && !raw.startsWith('[') ? `[${raw}]` : raw
  const url = parse(`http://${input}`)
  const bare = input.toLowerCase().replace(/\.$/, '')
  if (!url || url.port || url.username || url.pathname !== '/' || url.search || url.hash) {
    throw new InvalidTargetError(`not a bare host name or IP address: ${input}`)
  }
  if (url.hostname !== bare) {
    throw new InvalidTargetError(`not a bare host name or IP address: ${raw}`)
  }
  return { value: url.hostname, host: url.hostname }
}

function parse(input: string): URL | null {
  try {
    return new URL(input)
  } catch {
    return null
  }
}
