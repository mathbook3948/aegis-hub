import type { BrowseAction, BrowseResult } from '@shared/protocol'
import { GuardError, type Guard } from '../guard/guard'
import type { Browse } from '../browser'
import { startHostProxy } from './host-proxy'

export interface PlaywrightInput {
  url: string
  actions?: BrowseAction[]
  timeoutMs?: number
}

export const MAX_ACTIONS = 10
export const MAX_PAGE_REQUESTS = 100
const DEFAULT_TIMEOUT_MS = 20_000
const MAX_TIMEOUT_MS = 45_000
const MAX_SELECTOR = 300
const MAX_VALUE = 2000

export async function playwright(
  input: PlaywrightInput,
  guard: Guard,
  browse: Browse,
  signal?: AbortSignal
): Promise<BrowseResult & { budgetExhausted: boolean }> {
  const url = guard.check(input.url, 'GET')
  const actions = input.actions ?? []
  if (actions.length > MAX_ACTIONS) throw new GuardError(`at most ${MAX_ACTIONS} actions per call`)
  for (const action of actions) {
    if (action.type !== 'click' && action.type !== 'fill') throw new GuardError('actions are click or fill')
    if (!action.selector || action.selector.length > MAX_SELECTOR)
      throw new GuardError('the selector is empty or too long')
    if (action.type === 'fill' && action.value.length > MAX_VALUE) throw new GuardError('the value is too long')
  }
  await guard.acquire(signal)
  const proxy = await startHostProxy(guard.policy.host)
  const reserved = guard.reserve(MAX_PAGE_REQUESTS - 1)
  let spent = reserved
  try {
    const result = await browse(
      {
        host: guard.policy.host,
        url: url.href,
        actions,
        maxRequests: reserved + 1,
        allowWriteMethods: guard.policy.allowWriteMethods,
        intervalMs: Math.ceil(60_000 / guard.policy.ratePerMin),
        proxyPort: proxy.port,
        timeoutMs: Math.min(Math.max(input.timeoutMs ?? DEFAULT_TIMEOUT_MS, 1000), MAX_TIMEOUT_MS)
      },
      signal
    )
    spent = Math.min(reserved, Math.max(0, result.requests - 1))
    const blocked = [...result.blocked, ...proxy.refused.map((r) => `${r}: refused by the proxy`)]
    return { ...result, blocked, budgetExhausted: result.budgetHit && reserved < MAX_PAGE_REQUESTS - 1 }
  } finally {
    guard.refund(reserved - spent)
    await proxy.close()
  }
}
