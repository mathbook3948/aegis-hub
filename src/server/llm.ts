import {
  completeSimple,
  getEnvApiKey,
  getModels,
  getProviders,
  type KnownProvider,
  type Model
} from '@mariozechner/pi-ai'
import { Type } from 'typebox'
import {
  CUSTOM_PROVIDER,
  LLM_ROLES,
  MAX_ROLE_CHAIN,
  type LlmConnection,
  type LlmConnectionDraft,
  type LlmModelInfo,
  type LlmModelQuery,
  type LlmOverview,
  type LlmProbe,
  type LlmRole,
  type LlmRoles,
  type LlmTest
} from '@shared/api'
import type { AegisDb } from './db'
import { SecretTimeoutError, type Secrets } from './secrets'
import { AppError } from '@shared/i18n/errors'
import { message } from '@shared/i18n/messages'

const PREFERRED_MODELS: Record<string, string> = {
  anthropic: 'claude-sonnet-4-6',
  openai: 'gpt-5.5',
  google: 'gemini-3.1-pro-preview',
  xai: 'grok-4.3',
  deepseek: 'deepseek-v4-pro'
}
const ENV_FALLBACK = ['anthropic', 'openai', 'google']
const TEST_TIMEOUT_MS = 30_000
const MODELS_TIMEOUT_MS = 10_000
const MAX_LISTED_MODELS = 1000
const MAX_MODELS_BYTES = 2_000_000
const MAX_KEY_LENGTH = 4096
const MAX_FIELD_LENGTH = 512
const MAX_NAME_LENGTH = 80
const MIN_HINT_KEY_LENGTH = 12
const KEYLESS = 'not-needed'
const CUSTOM_CONTEXT_WINDOW = 128_000
const CUSTOM_MAX_TOKENS = 8192
const LIMITS = {
  temperature: { min: 0, max: 2 },
  max_tokens: { min: 1, max: 1_000_000 },
  context_window: { min: 1024, max: 10_000_000 }
} as const

export class LlmNotConfiguredError extends AppError {}

export interface ResolvedLlm {
  connection?: string
  fallbacks?: ResolvedLlm[]
  model: Model<string>
  apiKey: string
  temperature?: number
}

export type ScanModels = Record<LlmRole, ResolvedLlm>

type FetchLike = (input: string, init?: RequestInit) => Promise<Response>

interface ConnectionRow {
  id: number
  name: string
  provider: string
  model: string
  base_url: string
  api_key: string | null
  key_hint: string | null
  temperature: number | null
  max_tokens: number | null
  context_window: number | null
  created_at: string
}

export async function llmOverview(db: AegisDb, secrets: Secrets): Promise<LlmOverview> {
  return {
    connections: rows(db).map(toConnection),
    roles: readRoles(db),
    providers: allProviders(),
    keyStorage: await secrets.status()
  }
}

export async function saveConnection(db: AegisDb, secrets: Secrets, draft: LlmConnectionDraft): Promise<LlmOverview> {
  const clean = parseDraft(draft)
  const existing = draft.id === undefined ? undefined : row(db, draft.id)
  const key = draft.apiKey?.trim() ? await encryptKey(secrets, draft.apiKey) : null
  if (existing) {
    const providerChanged = !keyApplies(existing, clean.provider, clean.baseUrl)
    db.prepare(
      `UPDATE llm_connection SET name = ?, provider = ?, model = ?, base_url = ?, temperature = ?, max_tokens = ?, context_window = ?,
       api_key = CASE WHEN ? IS NOT NULL THEN ? WHEN ? THEN NULL ELSE api_key END,
       key_hint = CASE WHEN ? IS NOT NULL THEN ? WHEN ? THEN NULL ELSE key_hint END
       WHERE id = ?`
    ).run(
      clean.name,
      clean.provider,
      clean.model,
      clean.baseUrl,
      clean.temperature,
      clean.maxTokens,
      clean.contextWindow,
      key?.cipher ?? null,
      key?.cipher ?? null,
      providerChanged ? 1 : 0,
      key?.cipher ?? null,
      key?.hint ?? null,
      providerChanged ? 1 : 0,
      existing.id
    )
  } else {
    const id = Number(
      db
        .prepare(
          'INSERT INTO llm_connection (name, provider, model, base_url, temperature, max_tokens, context_window, api_key, key_hint) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)'
        )
        .run(
          clean.name,
          clean.provider,
          clean.model,
          clean.baseUrl,
          clean.temperature,
          clean.maxTokens,
          clean.contextWindow,
          key?.cipher ?? null,
          key?.hint ?? null
        ).lastInsertRowid
    )
    for (const role of ['planner', 'worker'] as const) {
      db.prepare(
        `INSERT INTO llm_role_chain (role, position, connection_id)
         SELECT ?, 0, ? WHERE NOT EXISTS (SELECT 1 FROM llm_role_chain WHERE role = ?)`
      ).run(role, id, role)
    }
  }
  return llmOverview(db, secrets)
}

export async function removeConnection(db: AegisDb, secrets: Secrets, id: number): Promise<LlmOverview> {
  row(db, id)
  db.prepare('DELETE FROM llm_connection WHERE id = ?').run(id)
  return llmOverview(db, secrets)
}

export async function clearConnectionKey(db: AegisDb, secrets: Secrets, id: number): Promise<LlmOverview> {
  row(db, id)
  db.prepare('UPDATE llm_connection SET api_key = NULL, key_hint = NULL WHERE id = ?').run(id)
  return llmOverview(db, secrets)
}

export async function setRoles(db: AegisDb, secrets: Secrets, roles: LlmRoles): Promise<LlmOverview> {
  const chains = parseRoles(roles)
  for (const role of LLM_ROLES) for (const id of chains[role]) row(db, id)
  db.exec('BEGIN')
  try {
    db.prepare('DELETE FROM llm_role_chain').run()
    const insert = db.prepare('INSERT INTO llm_role_chain (role, position, connection_id) VALUES (?, ?, ?)')
    for (const role of LLM_ROLES) chains[role].forEach((id, position) => insert.run(role, position, id))
    db.exec('COMMIT')
  } catch (error) {
    db.exec('ROLLBACK')
    throw error
  }
  return llmOverview(db, secrets)
}

function parseRoles(raw: unknown): LlmRoles {
  if (typeof raw !== 'object' || raw === null) throw new AppError(message('llm.bad_roles'))
  const input = raw as Record<string, unknown>
  const out: LlmRoles = { planner: [], worker: [], retest: [] }
  for (const role of LLM_ROLES) {
    const chain = input[role] ?? []
    if (
      !Array.isArray(chain) ||
      chain.length > MAX_ROLE_CHAIN ||
      !chain.every((id) => Number.isSafeInteger(id) && id > 0) ||
      new Set(chain).size !== chain.length
    ) {
      throw new AppError(message('llm.bad_roles'))
    }
    out[role] = chain as number[]
  }
  return out
}

export async function listModels(
  db: AegisDb,
  secrets: Secrets,
  query: LlmModelQuery,
  fetchImpl: FetchLike = fetch
): Promise<LlmModelInfo[]> {
  knownProvider(query.provider)
  if (query.provider !== CUSTOM_PROVIDER) return catalog(query.provider).map(catalogInfo)
  const baseUrl = parseBaseUrl(query.baseUrl ?? '')
  const saved = query.connectionId === undefined ? undefined : row(db, query.connectionId)
  const typed = query.apiKey?.trim()
  const key = typed || (keyApplies(saved, query.provider, baseUrl) ? await decryptKey(db, secrets, saved) : undefined)
  let response: Response
  try {
    response = await fetchImpl(`${baseUrl}/models`, {
      headers: key ? { Authorization: `Bearer ${key}` } : {},
      redirect: 'error',
      signal: AbortSignal.timeout(MODELS_TIMEOUT_MS)
    })
  } catch (error) {
    throw new LlmNotConfiguredError(message('llm.models_failed', { detail: describe(error) }))
  }
  if (!response.ok) throw new LlmNotConfiguredError(message('llm.models_failed', { detail: `HTTP ${response.status}` }))
  return parseModelList(await readCapped(response, MAX_MODELS_BYTES))
}

async function readCapped(response: Response, limit: number): Promise<string> {
  const declared = Number(response.headers.get('content-length'))
  const tooLarge = () => new LlmNotConfiguredError(message('llm.models_failed', { detail: 'too large' }))
  if (Number.isFinite(declared) && declared > limit) throw tooLarge()
  if (!response.body) return ''
  const reader = response.body.getReader()
  const chunks: Uint8Array[] = []
  let size = 0
  try {
    for (;;) {
      const { done, value } = await reader.read()
      if (done) break
      size += value.byteLength
      if (size > limit) {
        await reader.cancel()
        throw tooLarge()
      }
      chunks.push(value)
    }
  } catch (error) {
    if (error instanceof AppError) throw error
    throw new LlmNotConfiguredError(message('llm.models_failed', { detail: describe(error) }))
  }
  return new TextDecoder().decode(Buffer.concat(chunks))
}

export function parseModelList(text: string): LlmModelInfo[] {
  let body: unknown
  try {
    body = JSON.parse(text)
  } catch {
    throw new LlmNotConfiguredError(message('llm.models_failed', { detail: 'not JSON' }))
  }
  const list = (body as { data?: unknown; models?: unknown } | null)?.data ?? (body as { models?: unknown })?.models
  if (!Array.isArray(list)) throw new LlmNotConfiguredError(message('llm.models_failed', { detail: 'no data list' }))
  const seen = new Set<string>()
  const out: LlmModelInfo[] = []
  for (const item of list.slice(0, MAX_LISTED_MODELS)) {
    const entry = item as Record<string, unknown>
    const id = typeof entry?.id === 'string' ? entry.id : typeof entry?.name === 'string' ? entry.name : null
    if (!id || id.length > MAX_FIELD_LENGTH || seen.has(id)) continue
    seen.add(id)
    const window = [entry.context_length, entry.context_window, entry.max_context_length].find(
      (v): v is number => typeof v === 'number' && Number.isFinite(v) && v > 0
    )
    out.push({ id, name: id, contextWindow: window ?? null, maxTokens: null, reasoning: null, images: null })
  }
  return out.sort((a, b) => a.id.localeCompare(b.id, 'en', { numeric: true }))
}

export async function testConnection(db: AegisDb, secrets: Secrets, draft: LlmConnectionDraft): Promise<LlmTest> {
  let resolved: ResolvedLlm
  try {
    resolved = await draftLlm(db, secrets, draft)
  } catch (error) {
    return { reply: failure(error), tools: null }
  }
  const reply = await probe(async () => {
    const answer = await completeSimple(
      resolved.model,
      { messages: [{ role: 'user', content: 'Reply with the single word OK.', timestamp: Date.now() }] },
      { ...callOptions(resolved), maxTokens: 16 }
    )
    if (answer.stopReason === 'error' || answer.stopReason === 'aborted') {
      throw new LlmNotConfiguredError(message('llm.check_failed', { detail: answer.errorMessage ?? answer.stopReason }))
    }
  })
  if (!reply.ok) return { reply, tools: null }
  const tools = await probe(async () => {
    const answer = await completeSimple(
      resolved.model,
      {
        messages: [
          {
            role: 'user',
            content: 'Call the report_port tool with port 443. Do not answer in text.',
            timestamp: Date.now()
          }
        ],
        tools: [
          {
            name: 'report_port',
            description: 'Report a TCP port number.',
            parameters: Type.Object({ port: Type.Number() })
          }
        ]
      },
      { ...callOptions(resolved), maxTokens: 256 }
    )
    if (answer.stopReason === 'error' || answer.stopReason === 'aborted') {
      throw new LlmNotConfiguredError(message('llm.check_failed', { detail: answer.errorMessage ?? answer.stopReason }))
    }
    if (!answer.content.some((part) => part.type === 'toolCall' && part.name === 'report_port')) {
      throw new LlmNotConfiguredError(message('llm.no_tool_call'))
    }
  })
  return { reply, tools }
}

function callOptions(llm: ResolvedLlm) {
  return {
    apiKey: llm.apiKey,
    signal: AbortSignal.timeout(TEST_TIMEOUT_MS),
    ...(llm.temperature === undefined ? {} : { temperature: llm.temperature })
  }
}

export function scanModelsFromEnv(): ScanModels | null {
  const provider = ENV_FALLBACK.find((p) => getEnvApiKey(p))
  if (!provider) return null
  const llm: ResolvedLlm = {
    connection: provider,
    model: baseModel(provider, '', ''),
    apiKey: getEnvApiKey(provider) ?? ''
  }
  return { planner: llm, worker: llm, retest: llm }
}

export async function resolveScanModels(db: AegisDb, secrets: Secrets): Promise<ScanModels> {
  const roles = readRoles(db)
  const fallback = rows(db)[0]?.id ?? null
  if (fallback === null) {
    const fromEnv = scanModelsFromEnv()
    if (!fromEnv) throw new LlmNotConfiguredError(message('llm.no_connection'))
    return fromEnv
  }
  const cache = new Map<number, Promise<ResolvedLlm>>()
  const resolve = (id: number) => {
    let found = cache.get(id)
    if (!found) {
      found = Promise.resolve().then(() => resolveRow(db, secrets, row(db, id)))
      cache.set(id, found)
    }
    return found
  }
  const chainFor = async (role: LlmRole): Promise<ResolvedLlm> => {
    const [primary, ...others] = [roles[role], ...ROLE_FALLBACK[role].map((r) => roles[r])].find(
      (c) => c.length > 0
    ) ?? [fallback]
    const first = await resolve(primary)
    const rest = (await Promise.allSettled(others.map(resolve))).flatMap((r) =>
      r.status === 'fulfilled' ? [r.value] : []
    )
    return rest.length ? { ...first, fallbacks: rest } : first
  }
  return { planner: await chainFor('planner'), worker: await chainFor('worker'), retest: await chainFor('retest') }
}

const ROLE_FALLBACK: Record<LlmRole, LlmRole[]> = {
  planner: ['worker'],
  worker: ['planner'],
  retest: ['worker', 'planner']
}

async function resolveRow(db: AegisDb, secrets: Secrets, r: ConnectionRow): Promise<ResolvedLlm> {
  const base = baseModel(r.provider, r.model, r.base_url)
  const model = {
    ...base,
    contextWindow: r.context_window ?? base.contextWindow,
    maxTokens: r.max_tokens ?? base.maxTokens
  }
  const apiKey = await keyFor(db, secrets, r)
  const connection = r.name
  return r.temperature === null
    ? { connection, model, apiKey }
    : { connection, model, apiKey, temperature: r.temperature }
}

async function draftLlm(db: AegisDb, secrets: Secrets, draft: LlmConnectionDraft): Promise<ResolvedLlm> {
  const clean = parseDraft(draft)
  const saved = draft.id === undefined ? undefined : row(db, draft.id)
  const typed = draft.apiKey?.trim()
  const fromSaved = keyApplies(saved, clean.provider, clean.baseUrl) ? await decryptKey(db, secrets, saved) : undefined
  const apiKey = typed || fromSaved || envKey(clean.provider)
  if (!apiKey) throw new LlmNotConfiguredError(message('llm.no_key', { provider: clean.provider }))
  const base = baseModel(clean.provider, clean.model, clean.baseUrl)
  return {
    model: {
      ...base,
      contextWindow: clean.contextWindow ?? base.contextWindow,
      maxTokens: clean.maxTokens ?? base.maxTokens
    },
    apiKey,
    ...(clean.temperature === null ? {} : { temperature: clean.temperature })
  }
}

function baseModel(provider: string, id: string, baseUrl: string): Model<string> {
  if (provider === CUSTOM_PROVIDER) {
    if (!baseUrl || !id) throw new LlmNotConfiguredError(message('llm.custom_incomplete'))
    return customModel(baseUrl, id)
  }
  const models = catalog(provider)
  const model = id
    ? models.find((m) => m.id === id)
    : (models.find((m) => m.id === PREFERRED_MODELS[provider]) ?? models[0])
  if (!model) {
    throw new LlmNotConfiguredError(
      id ? message('llm.unknown_model', { provider, model: id }) : message('llm.no_model', { provider })
    )
  }
  return model
}

interface CleanDraft {
  name: string
  provider: string
  model: string
  baseUrl: string
  temperature: number | null
  maxTokens: number | null
  contextWindow: number | null
}

function parseDraft(draft: LlmConnectionDraft): CleanDraft {
  knownProvider(draft.provider)
  const custom = draft.provider === CUSTOM_PROVIDER
  const model = custom ? parseField(draft.model, 'model') : draft.model.trim()
  if (!custom && model && !catalog(draft.provider).some((m) => m.id === model)) {
    throw new LlmNotConfiguredError(message('llm.unknown_model', { provider: draft.provider, model }))
  }
  const name = draft.name.trim() || model || draft.provider
  if (name.length > MAX_NAME_LENGTH) throw new LlmNotConfiguredError(message('llm.field_too_long', { field: 'name' }))
  return {
    name,
    provider: draft.provider,
    model,
    baseUrl: custom ? parseBaseUrl(draft.baseUrl) : '',
    temperature: parseNumber(draft.temperature, 'temperature', false),
    maxTokens: parseNumber(draft.maxTokens, 'max_tokens', true),
    contextWindow: parseNumber(draft.contextWindow, 'context_window', true)
  }
}

function parseNumber(value: number | null, field: keyof typeof LIMITS, integer: boolean): number | null {
  if (value === null) return null
  const { min, max } = LIMITS[field]
  if (typeof value !== 'number' || !Number.isFinite(value) || value < min || value > max) {
    throw new LlmNotConfiguredError(message('llm.bad_number', { field, min, max }))
  }
  return integer ? Math.round(value) : value
}

function keyApplies(saved: ConnectionRow | undefined, provider: string, baseUrl: string): saved is ConnectionRow {
  if (!saved || saved.provider !== provider) return false
  return provider !== CUSTOM_PROVIDER || saved.base_url === baseUrl
}

async function encryptKey(secrets: Secrets, raw: string): Promise<{ cipher: string; hint: string | null }> {
  const key = raw.trim()
  if (key.length > MAX_KEY_LENGTH) throw new LlmNotConfiguredError(message('llm.key_too_long'))
  if ((await secrets.status()) === 'unavailable') throw new LlmNotConfiguredError(message('llm.cannot_encrypt'))
  return { cipher: await secrets.encrypt(key), hint: key.length >= MIN_HINT_KEY_LENGTH ? key.slice(-4) : null }
}

async function keyFor(db: AegisDb, secrets: Secrets, r: ConnectionRow): Promise<string> {
  const stored = await decryptKey(db, secrets, r)
  if (stored) return stored
  if (r.provider === CUSTOM_PROVIDER) return KEYLESS
  const fromEnv = envKey(r.provider)
  if (fromEnv) return fromEnv
  throw new LlmNotConfiguredError(message('llm.no_key', { provider: r.provider }))
}

function envKey(provider: string): string | undefined {
  if (provider === CUSTOM_PROVIDER) return KEYLESS
  return getEnvApiKey(provider)
}

async function decryptKey(db: AegisDb, secrets: Secrets, r: ConnectionRow): Promise<string | undefined> {
  if (!r.api_key) return undefined
  let decrypted
  try {
    decrypted = await secrets.decrypt(r.api_key)
  } catch (error) {
    if (error instanceof SecretTimeoutError) throw error
    throw new LlmNotConfiguredError(message('llm.key_unreadable', { provider: r.name }))
  }
  if (decrypted.reencrypt) {
    db.prepare('UPDATE llm_connection SET api_key = ? WHERE id = ?').run(await secrets.encrypt(decrypted.text), r.id)
  }
  return decrypted.text
}

async function probe(work: () => Promise<void>): Promise<LlmProbe> {
  const started = Date.now()
  try {
    await work()
    return { ok: true, ms: Date.now() - started }
  } catch (error) {
    return failure(error)
  }
}

function failure(error: unknown): LlmProbe {
  if (error instanceof AppError) return { ok: false, error: error.detail }
  return { ok: false, error: message('llm.check_failed', { detail: describe(error) }) }
}

function describe(error: unknown): string {
  return error instanceof Error ? error.message : String(error)
}

function customModel(baseUrl: string, id: string): Model<'openai-completions'> {
  return {
    id,
    name: id,
    api: 'openai-completions',
    provider: CUSTOM_PROVIDER,
    baseUrl,
    reasoning: false,
    input: ['text'],
    cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 },
    contextWindow: CUSTOM_CONTEXT_WINDOW,
    maxTokens: CUSTOM_MAX_TOKENS
  }
}

function parseBaseUrl(raw: string): string {
  const text = parseField(raw, 'base_url')
  let url: URL
  try {
    url = new URL(text)
  } catch {
    throw new LlmNotConfiguredError(message('llm.bad_base_url', { value: text }))
  }
  if (url.protocol !== 'http:' && url.protocol !== 'https:') {
    throw new LlmNotConfiguredError(message('llm.base_url_protocol'))
  }
  if (url.username || url.password) {
    throw new LlmNotConfiguredError(message('llm.base_url_credentials'))
  }
  return url.href.replace(/\/+$/, '')
}

function parseField(raw: string, what: 'model' | 'base_url'): string {
  const text = raw.trim()
  if (!text) throw new LlmNotConfiguredError(message('llm.field_empty', { field: what }))
  if (text.length > MAX_FIELD_LENGTH) throw new LlmNotConfiguredError(message('llm.field_too_long', { field: what }))
  return text
}

function catalogInfo(m: Model<string>): LlmModelInfo {
  return {
    id: m.id,
    name: m.name,
    contextWindow: m.contextWindow,
    maxTokens: m.maxTokens,
    reasoning: m.reasoning,
    images: m.input.includes('image')
  }
}

function allProviders(): string[] {
  return [...getProviders(), CUSTOM_PROVIDER]
}

function knownProvider(provider: string): void {
  if (!allProviders().includes(provider)) throw new LlmNotConfiguredError(message('llm.unknown_provider', { provider }))
}

function catalog(provider: string): Model<string>[] {
  if (!(getProviders() as string[]).includes(provider)) return []
  const models = getModels(provider as KnownProvider) as Model<string>[]
  return [...models].sort((a, b) => b.id.localeCompare(a.id, 'en', { numeric: true }))
}

function rows(db: AegisDb): ConnectionRow[] {
  return db.prepare('SELECT * FROM llm_connection ORDER BY id').all() as unknown as ConnectionRow[]
}

function row(db: AegisDb, id: number): ConnectionRow {
  const found = db.prepare('SELECT * FROM llm_connection WHERE id = ?').get(id) as unknown as ConnectionRow | undefined
  if (!found) throw new LlmNotConfiguredError(message('llm.connection_not_found', { id }))
  return found
}

function readRoles(db: AegisDb): LlmRoles {
  const roles: LlmRoles = { planner: [], worker: [], retest: [] }
  for (const r of db.prepare('SELECT role, connection_id FROM llm_role_chain ORDER BY role, position').all() as {
    role: LlmRole
    connection_id: number
  }[]) {
    roles[r.role].push(r.connection_id)
  }
  return roles
}

function toConnection(r: ConnectionRow): LlmConnection {
  const keySource = r.api_key ? 'stored' : r.provider !== CUSTOM_PROVIDER && getEnvApiKey(r.provider) ? 'env' : null
  return {
    id: r.id,
    name: r.name,
    provider: r.provider,
    model: r.model,
    baseUrl: r.base_url,
    temperature: r.temperature,
    maxTokens: r.max_tokens,
    contextWindow: r.context_window,
    keySource,
    keyHint: keySource === 'stored' ? r.key_hint : null,
    createdAt: r.created_at
  }
}
