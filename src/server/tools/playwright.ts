import type { BrowseAction, BrowseResult } from '@shared/protocol'
import { BudgetExhaustedError, GuardError, type Guard } from '../guard/guard'
import type { CookieJar } from './curl'
import type { Browse, Ticket } from '../browser'
import { startHostProxy } from './host-proxy'
import { message } from '@shared/i18n/messages'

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
  signal?: AbortSignal,
  jar: CookieJar = new Map()
): Promise<BrowseResult & { budgetExhausted: boolean }> {
  const url = guard.check(input.url, 'GET')
  const actions = input.actions ?? []
  if (actions.length > MAX_ACTIONS) throw new GuardError(message('guard.too_many_actions', { max: MAX_ACTIONS }))
  for (const action of actions) {
    if (action.type === 'evaluate') {
      if (!action.expression || action.expression.length > MAX_VALUE)
        throw new GuardError(message('guard.value_too_long'))
      continue
    }
    if (action.type !== 'click' && action.type !== 'fill') throw new GuardError(message('guard.bad_action'))
    if (!action.selector || action.selector.length > MAX_SELECTOR) {
      throw new GuardError(message('guard.bad_selector'))
    }
    if (action.type === 'fill' && action.value.length > MAX_VALUE) throw new GuardError(message('guard.value_too_long'))
  }
  if (guard.requestsLeft === 0) {
    throw new BudgetExhaustedError(message('guard.budget_used', { max: guard.policy.maxRequests ?? 0 }))
  }
  const timeoutMs = Math.min(Math.max(input.timeoutMs ?? DEFAULT_TIMEOUT_MS, 1000), MAX_TIMEOUT_MS)
  const deadline = Date.now() + timeoutMs
  let budgetExhausted = false
  const done = new AbortController()
  const ticket: Ticket = async () => {
    const wait = AbortSignal.timeout(Math.max(1, deadline - Date.now()))
    try {
      await guard.acquire(AbortSignal.any([done.signal, wait, ...(signal ? [signal] : [])]))
      return null
    } catch (error) {
      if (error instanceof BudgetExhaustedError) {
        budgetExhausted = true
        return error.message
      }
      if (done.signal.aborted) return 'the page call is over'
      if (wait.aborted) return 'the rate limit would hold this request past the page deadline'
      throw error
    }
  }
  const proxy = await startHostProxy(guard.policy.scope)
  try {
    const result = await browse(
      {
        scope: guard.policy.scope,
        url: url.href,
        actions,
        cookies: [...jar].map(([name, value]) => ({ name, value })),
        maxRequests: MAX_PAGE_REQUESTS,
        allowWriteMethods: guard.policy.allowWriteMethods,
        proxyPort: proxy.port,
        timeoutMs
      },
      ticket,
      signal
    )
    jar.clear()
    for (const cookie of result.cookies) jar.set(cookie.name, cookie.value)
    const blocked = [...result.blocked, ...proxy.refused.map((r) => `${r}: refused by the proxy`)]
    return { ...result, blocked, budgetExhausted }
  } finally {
    done.abort()
    await proxy.close()
  }
}
