import type { AegisDb } from '../db'
import { countAssets, pageAssets } from '../assets'
import { countTargets, createTarget, getTarget, listTargets, pageTargets, removeTarget, updateTarget } from '../targets'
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
  | 'target.update'
  | 'target.assets'
  | 'target.assetCounts'

export function targetHandlers(db: AegisDb, scans: ScanStore): Pick<HandlerMap, TargetMethods> {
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
    'target.update': async (input) => {
      if (scans.isActive(input.id)) throw new AppError(message('target.settings_locked'))
      return updateTarget(db, input)
    },
    'target.assets': async ({ id, kind, ...params }) => pageAssets(db, id, kind, params),
    'target.assetCounts': async ({ id }) => countAssets(db, id)
  }
}
