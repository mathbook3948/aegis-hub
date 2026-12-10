import { Resolver } from 'node:dns/promises'
import { isIP } from 'node:net'
import type { Guard } from '../guard/guard'
import { socketHost } from './nmap'

export const DNS_TYPES = ['A', 'AAAA', 'CNAME', 'MX', 'TXT', 'NS', 'SOA', 'CAA', 'PTR'] as const
export type DnsType = (typeof DNS_TYPES)[number]

const NAME_TYPES: DnsType[] = ['A', 'AAAA', 'CNAME', 'MX', 'TXT', 'NS', 'SOA', 'CAA']
const TIMEOUT_MS = 5000

export type DnsAnswer = { type: DnsType; records: unknown[] } | { type: DnsType; error: string }

export interface DigInput {
  types?: DnsType[]
}

export interface DigResult {
  name: string
  answers: DnsAnswer[]
  durationMs: number
}

export type DnsLookup = (name: string, type: DnsType, signal?: AbortSignal) => Promise<unknown[]>

export async function dig(
  input: DigInput,
  guard: Guard,
  lookup: DnsLookup = resolveDns,
  signal?: AbortSignal
): Promise<DigResult> {
  const started = Date.now()
  const name = socketHost(guard.policy.scope.host)
  const types = [...new Set(input.types ?? (isIP(name) ? ['PTR' as const] : NAME_TYPES))]
  await guard.acquire(signal)
  const answers = await Promise.all(
    types.map(async (type): Promise<DnsAnswer> => {
      try {
        return { type, records: await lookup(name, type, signal) }
      } catch (error) {
        signal?.throwIfAborted()
        const code = (error as NodeJS.ErrnoException).code
        return { type, error: code ?? (error instanceof Error ? error.message : String(error)) }
      }
    })
  )
  return { name, answers, durationMs: Date.now() - started }
}

export const resolveDns: DnsLookup = async (name, type, signal) => {
  const resolver = new Resolver({ timeout: TIMEOUT_MS, tries: 2 })
  const cancel = () => resolver.cancel()
  signal?.addEventListener('abort', cancel, { once: true })
  try {
    if (type === 'PTR') return isIP(name) ? await resolver.reverse(name) : await resolver.resolvePtr(name)
    const records: unknown = await resolver.resolve(name, type)
    return Array.isArray(records) ? records : [records]
  } finally {
    signal?.removeEventListener('abort', cancel)
  }
}
