import type { CurlResult, Target } from '@shared/api'
import type { AegisDb } from '../db'
import { Guard } from '../guard/guard'
import { pageAssets } from '../assets'
import {
  countTargets,
  createTarget,
  getTarget,
  guardPolicy,
  listTargets,
  pageTargets,
  removeTarget,
  updateTarget
} from '../targets'
import { curl, type Fetch } from '../tools/curl'
import type { HandlerMap } from '../rpc'
import type { ScanStore } from '../scan/store'
import { AppError } from '@shared/i18n/errors'
import { message } from '@shared/i18n/messages'

const RECENT = 6

type TargetMethods =
  | 'target.list'
  | 'target.page'
  | 'target.get'
  | 'target.summary'
  | 'target.create'
  | 'target.remove'
  | 'target.test'
  | 'target.update'
  | 'target.assets'

export function targetHandlers(db: AegisDb, scans: ScanStore, fetchImpl?: Fetch): Pick<HandlerMap, TargetMethods> {
  return {
    'target.list': async () => listTargets(db),
    'target.summary': async () => {
      const { recent, ...counts } = countTargets(db, RECENT)
      return { ...counts, recent: recent.map((target) => ({ target, scan: scans.summaryOf(target.id) })) }
    },
    'target.get': async ({ id }) => getTarget(db, id),
    'target.page': async (params) => {
      const page = pageTargets(db, params)
      return { items: page.items.map((target) => ({ target, scan: scans.summaryOf(target.id) })), next: page.next }
    },
    'target.create': async (input) => createTarget(db, input),
    'target.remove': async ({ id }) => {
      if (scans.isActive(id)) throw new AppError(message('target.scan_running'))
      return { removed: removeTarget(db, id) }
    },
    'target.test': async ({ id }) => testTarget(getTarget(db, id), fetchImpl),
    'target.update': async (input) => {
      if (scans.isActive(input.id)) throw new AppError(message('target.settings_locked'))
      return updateTarget(db, input)
    },
    'target.assets': async ({ id, kind, cursor, limit }) => pageAssets(db, id, kind, { cursor, limit })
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
