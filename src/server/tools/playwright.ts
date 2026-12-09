import type { BrowseAction, BrowseResult } from '@shared/protocol'
import { GuardError, type Guard } from '../guard/guard'
import type { Browse } from '../browser'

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
  const allowance = Math.min(MAX_PAGE_REQUESTS, guard.requestsLeft + 1)
  const result = await browse(
    {
      host: guard.policy.host,
      url: url.href,
      actions,
      maxRequests: allowance,
      allowWriteMethods: guard.policy.allowWriteMethods,
      timeoutMs: Math.min(Math.max(input.timeoutMs ?? DEFAULT_TIMEOUT_MS, 1000), MAX_TIMEOUT_MS)
    },
    signal
  )
  guard.charge(result.requests - 1)
  const budgetExhausted = guard.requestsLeft === 0 && result.blocked.some((b) => b.includes('budget'))
  return { ...result, budgetExhausted }
}
