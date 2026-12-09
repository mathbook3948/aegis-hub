import type { CurlResult, Target } from '@shared/api'
import type { AegisDb } from '../db'
import { Guard } from '../guard/guard'
import { createTarget, getTarget, guardPolicy, listTargets, removeTarget } from '../targets'
import { curl, type Fetch } from '../tools/curl'
import type { HandlerMap } from '../rpc'

type TargetMethods = 'target.list' | 'target.create' | 'target.remove' | 'target.test'

export function targetHandlers(db: AegisDb, fetchImpl?: Fetch): Pick<HandlerMap, TargetMethods> {
  return {
    'target.list': async () => listTargets(db),
    'target.create': async (input) => createTarget(db, input),
    'target.remove': async ({ id }) => ({ removed: removeTarget(db, id) }),
    'target.test': async ({ id }) => testTarget(getTarget(db, id), fetchImpl)
  }
}

async function testTarget(target: Target, fetchImpl?: Fetch): Promise<CurlResult> {
  const guard = new Guard({ ...guardPolicy(target), maxRequests: 12 })
  if (target.kind === 'url') return curl({ url: target.value }, guard, fetchImpl)
  try {
    return await curl({ url: `https://${target.value}/` }, guard, fetchImpl)
  } catch {
    return curl({ url: `http://${target.value}/` }, guard, fetchImpl)
  }
}
