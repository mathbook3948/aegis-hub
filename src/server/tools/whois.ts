import { isIP } from 'node:net'
import type { Guard } from '../guard/guard'
import type { Fetch } from './curl'
import { MAX_BODY_BYTES } from './curl'
import { socketHost } from './nmap'
import { AppError } from '@shared/i18n/errors'
import { message } from '@shared/i18n/messages'

const RDAP_BASE = 'https://rdap.org'
const TIMEOUT_MS = 15_000
const MAX_TRIES = 5

export interface WhoisResult {
  query: string
  url: string
  status: number
  tried: string[]
  body: string
  durationMs: number
}

export async function whois(guard: Guard, fetchImpl: Fetch = fetch, signal?: AbortSignal): Promise<WhoisResult> {
  const started = Date.now()
  const host = socketHost(guard.policy.scope.host)
  const paths = isIP(host) ? [`ip/${host}`] : domainPaths(host)
  if (paths.length === 0) throw new AppError(message('tool.whois_no_domain', { host }))
  await guard.acquire(signal)
  const tried: string[] = []
  let last: { url: string; status: number; body: string } | null = null
  for (const path of paths) {
    tried.push(path)
    const response = await fetchImpl(`${RDAP_BASE}/${path}`, {
      headers: { accept: 'application/rdap+json, application/json' },
      signal: signal ? AbortSignal.any([signal, AbortSignal.timeout(TIMEOUT_MS)]) : AbortSignal.timeout(TIMEOUT_MS)
    })
    const body = (await response.text()).slice(0, MAX_BODY_BYTES)
    last = { url: response.url || `${RDAP_BASE}/${path}`, status: response.status, body }
    if (response.ok) break
  }
  if (last === null) throw new AppError(message('tool.whois_no_domain', { host }))
  return { query: host, ...last, tried, durationMs: Date.now() - started }
}

function domainPaths(host: string): string[] {
  const labels = host.toLowerCase().replace(/\.$/, '').split('.')
  const names: string[] = []
  for (let i = 0; i <= labels.length - 2; i++) names.push(labels.slice(i).join('.'))
  return names.slice(-MAX_TRIES).map((name) => `domain/${name}`)
}

interface RdapEntity {
  roles?: string[]
  vcardArray?: [string, [string, unknown, string, unknown][]]
  entities?: RdapEntity[]
}

interface Rdap {
  ldhName?: string
  name?: string
  handle?: string
  startAddress?: string
  endAddress?: string
  country?: string
  status?: string[]
  events?: { eventAction?: string; eventDate?: string }[]
  nameservers?: { ldhName?: string }[]
  entities?: RdapEntity[]
}

export function whoisText(r: WhoisResult): string {
  const head = [`RDAP ${r.query}: ${r.url} HTTP ${r.status}`, `tried: ${r.tried.join(', ')}`]
  let data: Rdap
  try {
    data = JSON.parse(r.body) as Rdap
  } catch {
    return [...head, '', r.body].join('\n')
  }
  const line = (label: string, value: string | undefined) => (value ? [`${label}: ${value}`] : [])
  const range = data.startAddress && data.endAddress ? `${data.startAddress} - ${data.endAddress}` : undefined
  return [
    ...head,
    ...line('name', data.ldhName ?? data.name),
    ...line('handle', data.handle),
    ...line('range', range),
    ...line('country', data.country),
    ...line('status', data.status?.join(', ')),
    ...(data.events ?? []).flatMap((e) => line(e.eventAction ?? 'event', e.eventDate)),
    ...line('nameservers', data.nameservers?.flatMap((n) => n.ldhName ?? []).join(', ')),
    ...entityNames(data.entities ?? []).map(([role, name]) => `${role}: ${name}`),
    '',
    JSON.stringify(data, null, 2)
  ].join('\n')
}

function entityNames(entities: RdapEntity[]): [string, string][] {
  return entities.flatMap((entity) => {
    const fn = entity.vcardArray?.[1]?.find((field) => field[0] === 'fn')?.[3]
    const own: [string, string][] =
      typeof fn === 'string' && fn !== '' ? (entity.roles ?? ['entity']).map((role) => [role, fn]) : []
    return [...own, ...entityNames(entity.entities ?? [])]
  })
}
