import type { AegisDb } from '../db'
import {
  clearConnectionKey,
  listModels,
  llmOverview,
  removeConnection,
  saveConnection,
  setRoles,
  testConnection
} from '../llm'
import type { HandlerMap } from '../rpc'
import type { Secrets } from '../secrets'
import type { Fetch } from '../tools/curl'
import { usageReport } from '../usage'

type LlmMethods =
  | 'llm.overview'
  | 'llm.models'
  | 'llm.save'
  | 'llm.remove'
  | 'llm.clearKey'
  | 'llm.setRoles'
  | 'llm.test'
  | 'llm.usage'

export function llmHandlers(db: AegisDb, secrets: Secrets, fetchImpl?: Fetch): Pick<HandlerMap, LlmMethods> {
  return {
    'llm.overview': () => llmOverview(db, secrets),
    'llm.models': (query) => listModels(db, secrets, query, fetchImpl),
    'llm.save': (draft) => saveConnection(db, secrets, draft),
    'llm.remove': ({ id }) => removeConnection(db, secrets, id),
    'llm.clearKey': ({ id }) => clearConnectionKey(db, secrets, id),
    'llm.setRoles': (roles) => setRoles(db, secrets, roles),
    'llm.test': (draft) => testConnection(db, secrets, draft),
    'llm.usage': async (query) => usageReport(db, query)
  }
}
