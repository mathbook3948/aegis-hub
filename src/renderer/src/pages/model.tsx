import { useCallback, useState } from 'react'
import { CheckCircle2, Loader2, Plus, RefreshCw, Trash2, Users, Wifi, XCircle } from 'lucide-react'
import {
  CUSTOM_PROVIDER,
  LLM_ROLES,
  MAX_ROLE_CHAIN,
  type LlmConnection,
  type LlmConnectionDraft,
  type LlmModelInfo,
  type LlmOverview,
  type LlmProbe,
  type LlmRole,
  type LlmRoles,
  type LlmTest
} from '@shared/api'
import {
  EmptyRow,
  ErrorText,
  FormRow,
  LinkRow,
  PageHeader,
  Panel,
  IconAction,
  RowActions,
  SelectField,
  ToneBadge
} from '@renderer/components/page'
import { Badge } from '@renderer/components/ui/badge'
import { Button } from '@renderer/components/ui/button'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  DialogTrigger
} from '@renderer/components/ui/dialog'
import { Input } from '@renderer/components/ui/input'
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from '@renderer/components/ui/sheet'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@renderer/components/ui/table'
import { type Messages, useI18n } from '@renderer/i18n'
import { useQuery } from '@renderer/lib/hooks'
import { providerLabel, sortProviders } from '@renderer/lib/providers'
import { server } from '@renderer/lib/server'
import { cn } from '@renderer/lib/utils'

const loadOverview = () => server.call('llm.overview')

type TestState = { kind: 'running' } | { kind: 'done'; result: LlmTest }

interface Editing {
  connection: LlmConnection | null
}

export function ModelSettings() {
  const { t } = useI18n()
  const overview = useQuery(loadOverview)
  const [local, setLocal] = useState<LlmOverview | null>(null)
  const data = local ?? overview.data
  const [editing, setEditing] = useState<Editing | null>(null)
  const [tests, setTests] = useState<Record<number, TestState>>({})
  const [error, setError] = useState<unknown>(null)

  const apply = (next: LlmOverview) => {
    setLocal(next)
    setError(null)
  }

  const runTest = async (connection: LlmConnection) => {
    setTests((prev) => ({ ...prev, [connection.id]: { kind: 'running' } }))
    try {
      const result = await server.call('llm.test', draftOf(connection))
      setTests((prev) => ({ ...prev, [connection.id]: { kind: 'done', result } }))
    } catch (e) {
      setTests((prev) => {
        const { [connection.id]: _gone, ...rest } = prev
        return rest
      })
      setError(e)
    }
  }

  const forget = (id: number) =>
    setTests((prev) => {
      const { [id]: _gone, ...rest } = prev
      return rest
    })

  const remove = (connection: LlmConnection) =>
    server
      .call('llm.remove', { id: connection.id })
      .then((next) => {
        forget(connection.id)
        apply(next)
      })
      .catch(setError)

  const label = (id: string) => providerLabel(id, t.model.custom)

  return (
    <>
      <PageHeader
        title={t.nav.model}
        description={t.model.description}
        actions={
          <>
            {data && <RolesDialog overview={data} onSaved={apply} />}
            <Button onClick={() => setEditing({ connection: null })} disabled={!data}>
              <Plus />
              {t.model.add}
            </Button>
          </>
        }
      />
      <ErrorText error={error ?? overview.error} />
      {data && (
        <Panel title={t.model.connections}>
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead className="w-full pl-4">{t.model.name}</TableHead>
                <TableHead className="hidden lg:table-cell">{t.model.provider}</TableHead>
                <TableHead>{t.model.usedBy}</TableHead>
                <TableHead className="hidden xl:table-cell">{t.model.key}</TableHead>
                <TableHead>{t.model.lastTest}</TableHead>
                <TableHead className="pr-4" />
              </TableRow>
            </TableHeader>
            <TableBody>
              {data.connections.length === 0 ? (
                <EmptyRow colSpan={6} text={t.model.noConnections} />
              ) : (
                data.connections.map((c) => (
                  <LinkRow key={c.id} open={() => setEditing({ connection: c })} label={t.model.openLabel(c.name)}>
                    <TableCell className="max-w-0 pl-4">
                      <div className="truncate font-medium">{c.name}</div>
                      <div className="truncate text-muted-foreground text-xs">
                        {c.model || t.model.defaultModel}
                        {c.provider === CUSTOM_PROVIDER && ` @ ${c.baseUrl}`}
                      </div>
                    </TableCell>
                    <TableCell className="hidden lg:table-cell">{label(c.provider)}</TableCell>
                    <TableCell>
                      <div className="flex gap-1">
                        {LLM_ROLES.filter((r) => data.roles[r].includes(c.id)).map((r) => (
                          <Badge key={r} variant={data.roles[r][0] === c.id ? 'secondary' : 'outline'}>
                            {data.roles[r][0] === c.id ? t.model.role[r] : t.model.fallbackBadge(t.model.role[r])}
                          </Badge>
                        ))}
                      </div>
                    </TableCell>
                    <TableCell className="hidden text-muted-foreground xl:table-cell">{keyText(c, t)}</TableCell>
                    <TableCell>
                      <TestSummary state={tests[c.id]} />
                    </TableCell>
                    <TableCell className="pr-4">
                      <RowActions>
                        <IconAction
                          icon={Wifi}
                          tip={t.model.test}
                          label={t.model.testLabel(c.name)}
                          disabled={tests[c.id]?.kind === 'running'}
                          onClick={() => void runTest(c)}
                        />
                        <IconAction
                          icon={Trash2}
                          destructive
                          tip={t.model.remove}
                          label={t.model.removeLabel(c.name)}
                          onClick={() => void remove(c)}
                        />
                      </RowActions>
                    </TableCell>
                  </LinkRow>
                ))
              )}
            </TableBody>
          </Table>
        </Panel>
      )}
      {data && (
        <ConnectionSheet
          editing={editing}
          overview={data}
          onClose={() => setEditing(null)}
          onSaved={(next, tested) => {
            apply(next)
            const id = editing?.connection?.id ?? next.connections.at(-1)?.id
            if (id !== undefined) {
              if (tested) setTests((prev) => ({ ...prev, [id]: { kind: 'done', result: tested } }))
              else forget(id)
            }
            setEditing(null)
          }}
          onChanged={(next) => {
            const id = editing?.connection?.id
            if (id !== undefined) forget(id)
            apply(next)
          }}
        />
      )}
    </>
  )
}

function RolesDialog({ overview, onSaved }: { overview: LlmOverview; onSaved: (next: LlmOverview) => void }) {
  const { t } = useI18n()
  const [open, setOpen] = useState(false)
  const [busy, setBusy] = useState(false)
  return (
    <Dialog open={open} onOpenChange={(next) => !busy && setOpen(next)}>
      <DialogTrigger asChild>
        <Button variant="outline" disabled={overview.connections.length === 0}>
          <Users />
          {t.model.roles}
        </Button>
      </DialogTrigger>
      <DialogContent className="flex max-h-[calc(100vh-4rem)] flex-col gap-0 p-0 sm:max-w-2xl">
        <DialogHeader className="border-b px-6 py-4">
          <DialogTitle>{t.model.roles}</DialogTitle>
          <DialogDescription>{t.model.rolesHint}</DialogDescription>
        </DialogHeader>
        <RolesForm
          overview={overview}
          busy={busy}
          onBusy={setBusy}
          onCancel={() => setOpen(false)}
          onSaved={(next) => {
            onSaved(next)
            setOpen(false)
          }}
        />
      </DialogContent>
    </Dialog>
  )
}

function RolesForm({
  overview,
  busy,
  onBusy,
  onCancel,
  onSaved
}: {
  overview: LlmOverview
  busy: boolean
  onBusy: (busy: boolean) => void
  onCancel: () => void
  onSaved: (next: LlmOverview) => void
}) {
  const { t } = useI18n()
  const NONE = 'none'
  const [roles, setRoles] = useState<LlmRoles>(overview.roles)
  const [error, setError] = useState<unknown>(null)
  const pick = (role: LlmRole, position: number, value: string) =>
    setRoles((prev) => ({ ...prev, [role]: placeInChain(prev[role], position, value === NONE ? null : Number(value)) }))
  const save = () => {
    onBusy(true)
    setError(null)
    server
      .call('llm.setRoles', roles)
      .then(onSaved)
      .catch(setError)
      .finally(() => onBusy(false))
  }

  return (
    <>
      <div className="min-h-0 flex-1 divide-y overflow-y-auto">
        {LLM_ROLES.map((role) => {
          const chain = roles[role]
          const slots = Math.min(MAX_ROLE_CHAIN, chain.length + 1)
          return (
            <FormRow key={role} id={`llm-role-${role}`} label={t.model.role[role]} hint={t.model.roleHint[role]}>
              <div className="flex flex-col gap-2">
                {Array.from({ length: slots }, (_, position) => {
                  const taken = chain.filter((__, i) => i !== position)
                  const label = position === 0 ? t.model.primary : t.model.fallbackN(position)
                  return (
                    <div key={position} className="grid grid-cols-[5rem_minmax(0,1fr)] items-center gap-3">
                      <span className="text-xs text-muted-foreground">{label}</span>
                      <SelectField
                        id={position === 0 ? `llm-role-${role}` : undefined}
                        label={`${t.model.role[role]} ${label}`}
                        value={chain[position] === undefined ? NONE : String(chain[position])}
                        options={[
                          { value: NONE, label: position === 0 ? t.model.follow[role] : t.model.noFallback },
                          ...overview.connections
                            .filter((c) => !taken.includes(c.id))
                            .map((c) => ({ value: String(c.id), label: c.name }))
                        ]}
                        onChange={(v) => pick(role, position, v)}
                        disabled={busy}
                        className="w-full"
                      />
                    </div>
                  )
                })}
              </div>
            </FormRow>
          )
        })}
      </div>
      <div className="flex flex-col gap-3 border-t bg-muted/30 px-6 py-4">
        <ErrorText error={error} />
        <div className="flex items-center justify-end gap-2">
          <Button variant="ghost" disabled={busy} onClick={onCancel}>
            {t.model.cancel}
          </Button>
          <Button disabled={busy} onClick={save}>
            {t.model.save}
          </Button>
        </div>
      </div>
    </>
  )
}

function placeInChain(chain: number[], position: number, id: number | null): number[] {
  if (id === null) return position === 0 ? [] : chain.filter((__, i) => i !== position)
  const next = [...chain]
  next[position] = id
  return next.filter((other, i) => other !== id || i === position)
}

function TestSummary({ state }: { state: TestState | undefined }) {
  const { t } = useI18n()
  if (!state) return <span className="text-muted-foreground text-xs">{t.model.notTested}</span>
  if (state.kind === 'running') return <Loader2 className="size-4 animate-spin text-muted-foreground" />
  const { reply, tools } = state.result
  return (
    <div className="flex flex-wrap gap-1">
      <ToneBadge tone={reply.ok ? 'success' : 'danger'}>{t.model.probe.reply}</ToneBadge>
      {tools && <ToneBadge tone={tools.ok ? 'success' : 'danger'}>{t.model.probe.tools}</ToneBadge>}
    </div>
  )
}

interface Form {
  name: string
  provider: string
  model: string
  baseUrl: string
  apiKey: string
  temperature: string
  maxTokens: string
  contextWindow: string
}

const emptyForm: Form = {
  name: '',
  provider: 'anthropic',
  model: '',
  baseUrl: '',
  apiKey: '',
  temperature: '',
  maxTokens: '',
  contextWindow: ''
}

function formOf(c: LlmConnection | null): Form {
  if (!c) return emptyForm
  return {
    name: c.name,
    provider: c.provider,
    model: c.model,
    baseUrl: c.baseUrl,
    apiKey: '',
    temperature: c.temperature === null ? '' : String(c.temperature),
    maxTokens: c.maxTokens === null ? '' : String(c.maxTokens),
    contextWindow: c.contextWindow === null ? '' : String(c.contextWindow)
  }
}

function draftOf(c: LlmConnection): LlmConnectionDraft {
  return {
    id: c.id,
    name: c.name,
    provider: c.provider,
    model: c.model,
    baseUrl: c.baseUrl,
    temperature: c.temperature,
    maxTokens: c.maxTokens,
    contextWindow: c.contextWindow
  }
}

const toNumber = (text: string): number | null | 'bad' => {
  const trimmed = text.trim()
  if (trimmed === '') return null
  const value = Number(trimmed)
  return Number.isFinite(value) ? value : 'bad'
}

function ConnectionSheet({
  editing,
  overview,
  onClose,
  onSaved,
  onChanged
}: {
  editing: Editing | null
  overview: LlmOverview
  onClose: () => void
  onSaved: (next: LlmOverview, tested: LlmTest | null) => void
  onChanged: (next: LlmOverview) => void
}) {
  const { t } = useI18n()
  return (
    <Sheet open={editing !== null} onOpenChange={(open) => !open && onClose()}>
      <SheetContent className="w-full overflow-y-auto sm:max-w-2xl">
        <SheetHeader className="border-b">
          <SheetTitle>{editing?.connection ? t.model.editConnection : t.model.newConnection}</SheetTitle>
          <SheetDescription>{t.model.sheetHint}</SheetDescription>
        </SheetHeader>
        {editing && (
          <ConnectionForm
            key={editing.connection?.id ?? 'new'}
            connection={editing.connection}
            overview={overview}
            onCancel={onClose}
            onSaved={onSaved}
            onChanged={onChanged}
          />
        )}
      </SheetContent>
    </Sheet>
  )
}

function ConnectionForm({
  connection,
  overview,
  onCancel,
  onSaved,
  onChanged
}: {
  connection: LlmConnection | null
  overview: LlmOverview
  onCancel: () => void
  onSaved: (next: LlmOverview, tested: LlmTest | null) => void
  onChanged: (next: LlmOverview) => void
}) {
  const { t } = useI18n()
  const [form, setForm] = useState<Form>(() => formOf(connection))
  const [fetched, setFetched] = useState<LlmModelInfo[] | null>(null)
  const [loadingModels, setLoadingModels] = useState(false)
  const [test, setTest] = useState<TestState | null>(null)
  const [error, setError] = useState<unknown>(null)
  const [busy, setBusy] = useState(false)
  const [keyCleared, setKeyCleared] = useState(false)
  const custom = form.provider === CUSTOM_PROVIDER
  const sameHost = !custom || connection?.baseUrl === form.baseUrl.trim().replace(/\/+$/, '')
  const saved = connection && connection.provider === form.provider && sameHost && !keyCleared ? connection : null
  const loadCatalog = useCallback(
    () => (custom ? Promise.resolve(null) : server.call('llm.models', { provider: form.provider })),
    [custom, form.provider]
  )
  const catalog = useQuery(loadCatalog)
  const models = custom ? fetched : catalog.data

  const loadModels = async () => {
    setLoadingModels(true)
    setError(null)
    try {
      setFetched(
        await server.call('llm.models', {
          provider: form.provider,
          baseUrl: form.baseUrl,
          apiKey: form.apiKey,
          connectionId: connection?.id
        })
      )
    } catch (e) {
      setFetched(null)
      setError(e)
    } finally {
      setLoadingModels(false)
    }
  }

  const update = (patch: Partial<Form>) => {
    setTest(null)
    if (patch.provider !== undefined || patch.baseUrl !== undefined || patch.apiKey !== undefined) setFetched(null)
    setForm((prev) => ({ ...prev, ...patch }))
  }

  const draft = (): LlmConnectionDraft | null => {
    const numbers = [toNumber(form.temperature), toNumber(form.maxTokens), toNumber(form.contextWindow)]
    if (numbers.includes('bad')) return null
    const [temperature, maxTokens, contextWindow] = numbers as (number | null)[]
    return {
      ...(connection ? { id: connection.id } : {}),
      name: form.name,
      provider: form.provider,
      model: form.model,
      baseUrl: form.baseUrl,
      apiKey: form.apiKey,
      temperature: temperature ?? null,
      maxTokens: maxTokens ?? null,
      contextWindow: contextWindow ?? null
    }
  }

  const check = async () => {
    const d = draft()
    if (!d) return
    setTest({ kind: 'running' })
    setError(null)
    try {
      setTest({ kind: 'done', result: await server.call('llm.test', d) })
    } catch (e) {
      setTest(null)
      setError(e)
    }
  }

  const save = async () => {
    const d = draft()
    if (!d) return
    setBusy(true)
    setError(null)
    try {
      onSaved(await server.call('llm.save', d), test?.kind === 'done' ? test.result : null)
    } catch (e) {
      setError(e)
    } finally {
      setBusy(false)
    }
  }

  const clearKey = async () => {
    if (!connection) return
    try {
      onChanged(await server.call('llm.clearKey', { id: connection.id }))
      setKeyCleared(true)
      setTest(null)
    } catch (e) {
      setError(e)
    }
  }

  const info = models?.find((m) => m.id === (form.model || models[0]?.id))
  const bad = (text: string) => toNumber(text) === 'bad'
  const label = (id: string) => providerLabel(id, t.model.custom)
  const incomplete = custom && (!form.baseUrl.trim() || !form.model.trim())

  return (
    <div className="flex flex-col">
      <div className="divide-y">
        <FormRow id="llm-name" label={t.model.name} hint={t.model.nameHint}>
          <Input id="llm-name" value={form.name} onChange={(e) => update({ name: e.target.value })} />
        </FormRow>
        <FormRow id="llm-provider" label={t.model.provider} hint={t.model.providerHint}>
          <SelectField
            id="llm-provider"
            label={t.model.provider}
            value={form.provider}
            options={sortProviders(overview.providers).map((p) => ({ value: p, label: label(p) }))}
            onChange={(provider) => update({ provider, model: '' })}
            className="w-full"
          />
        </FormRow>
        {custom && (
          <FormRow id="llm-base-url" label={t.model.baseUrl} hint={t.model.baseUrlHint}>
            <Input
              id="llm-base-url"
              placeholder="http://localhost:11434/v1"
              value={form.baseUrl}
              onChange={(e) => update({ baseUrl: e.target.value })}
            />
          </FormRow>
        )}
        <FormRow id="llm-model" label={t.model.model} hint={custom ? t.model.modelCustomHint : t.model.modelHint}>
          {custom ? (
            <div className="flex flex-col gap-2">
              <div className="flex gap-2">
                <Input
                  id="llm-model"
                  aria-label={t.model.modelName}
                  placeholder="qwen2.5-coder:32b"
                  value={form.model}
                  onChange={(e) => update({ model: e.target.value })}
                />
                <Button
                  variant="outline"
                  className="shrink-0"
                  disabled={!form.baseUrl.trim() || loadingModels}
                  onClick={() => void loadModels()}
                >
                  {loadingModels ? <Loader2 className="animate-spin" /> : <RefreshCw />}
                  {t.model.loadModels}
                </Button>
              </div>
              {models && models.length > 0 && (
                <SelectField
                  label={t.model.pickModel}
                  value={models.some((m) => m.id === form.model) ? form.model : ''}
                  options={models.map((m) => ({ value: m.id, label: m.name }))}
                  onChange={(model) => update({ model })}
                  className="w-full"
                />
              )}
              {fetched && <p className="text-muted-foreground text-xs">{t.model.modelsLoaded(fetched.length)}</p>}
            </div>
          ) : (
            <SelectField
              id="llm-model"
              label={t.model.model}
              value={form.model || 'default'}
              options={[
                { value: 'default', label: t.model.defaultModel },
                ...(models ?? []).map((m) => ({ value: m.id, label: m.name }))
              ]}
              onChange={(model) => update({ model: model === 'default' ? '' : model })}
              className="w-full"
            />
          )}
          {info && <ModelInfo info={info} />}
        </FormRow>
        <FormRow
          id="llm-api-key"
          label={t.model.apiKey}
          hint={custom ? `${t.model.apiKeyHint} ${t.model.customKeyHint}` : t.model.apiKeyHint}
        >
          <div className="flex gap-2">
            <Input
              id="llm-api-key"
              type="password"
              autoComplete="off"
              disabled={overview.keyStorage === 'unavailable'}
              placeholder={
                saved?.keySource === 'stored' ? t.model.keyStoredPlaceholder(saved.keyHint) : t.model.keyPlaceholder
              }
              value={form.apiKey}
              onChange={(e) => update({ apiKey: e.target.value })}
            />
            {saved?.keySource === 'stored' && (
              <Button
                variant="outline"
                size="icon"
                className="shrink-0 text-destructive"
                aria-label={t.model.removeKey}
                title={t.model.removeKey}
                onClick={() => void clearKey()}
              >
                <Trash2 />
              </Button>
            )}
          </div>
          {overview.keyStorage === 'unavailable' && (
            <p className="mt-2 text-destructive text-xs">{t.model.keyUnavailable}</p>
          )}
          {overview.keyStorage === 'basic' && <p className="mt-2 text-warning text-xs">{t.model.keyBasic}</p>}
          {saved?.keySource === 'env' && <p className="mt-2 text-muted-foreground text-xs">{t.model.keyEnv}</p>}
          {keyCleared && <p className="mt-2 text-muted-foreground text-xs">{t.model.keyRemoved}</p>}
        </FormRow>
        <FormRow id="llm-temperature" label={t.model.parameters} hint={t.model.parametersHint}>
          <div className="grid grid-cols-3 gap-3">
            <NumberField
              id="llm-temperature"
              label={t.model.temperature}
              value={form.temperature}
              placeholder={t.model.defaultValue('-')}
              invalid={bad(form.temperature)}
              step="0.1"
              onChange={(temperature) => update({ temperature })}
            />
            <NumberField
              id="llm-max-tokens"
              label={t.model.maxTokens}
              value={form.maxTokens}
              placeholder={t.model.defaultValue(info?.maxTokens ? formatTokens(info.maxTokens) : '-')}
              invalid={bad(form.maxTokens)}
              onChange={(maxTokens) => update({ maxTokens })}
            />
            <NumberField
              id="llm-context-window"
              label={t.model.contextWindow}
              value={form.contextWindow}
              placeholder={t.model.defaultValue(info?.contextWindow ? formatTokens(info.contextWindow) : '-')}
              invalid={bad(form.contextWindow)}
              onChange={(contextWindow) => update({ contextWindow })}
            />
          </div>
          <p className="mt-2 text-muted-foreground text-xs">{t.model.temperatureHint}</p>
        </FormRow>
      </div>
      <div className="flex flex-col gap-3 border-t bg-muted/30 px-6 py-4">
        <ErrorText error={error ?? catalog.error} />
        {test && <TestDetail state={test} />}
        <div className="flex items-center justify-end gap-2">
          <Button variant="ghost" onClick={onCancel}>
            {t.model.cancel}
          </Button>
          <Button
            variant="outline"
            disabled={incomplete || test?.kind === 'running' || draft() === null}
            onClick={() => void check()}
          >
            {t.model.check}
          </Button>
          <Button disabled={busy || incomplete || draft() === null} onClick={() => void save()}>
            {t.model.save}
          </Button>
        </div>
      </div>
    </div>
  )
}

function NumberField({
  id,
  label,
  value,
  placeholder,
  invalid,
  step,
  onChange
}: {
  id: string
  label: string
  value: string
  placeholder: string
  invalid: boolean
  step?: string
  onChange: (value: string) => void
}) {
  const { t } = useI18n()
  return (
    <div className="flex flex-col gap-1">
      <label htmlFor={id} className="text-muted-foreground text-xs">
        {label}
      </label>
      <Input
        id={id}
        inputMode="decimal"
        step={step}
        placeholder={placeholder}
        aria-invalid={invalid}
        value={value}
        onChange={(e) => onChange(e.target.value)}
      />
      {invalid && <span className="text-destructive text-xs">{t.model.notANumber}</span>}
    </div>
  )
}

function ModelInfo({ info }: { info: LlmModelInfo }) {
  const { t } = useI18n()
  const tags = [
    info.contextWindow ? t.model.modelInfo.context(formatTokens(info.contextWindow)) : null,
    info.maxTokens ? t.model.modelInfo.output(formatTokens(info.maxTokens)) : null,
    info.reasoning ? t.model.modelInfo.reasoning : null,
    info.images ? t.model.modelInfo.images : null
  ].filter((tag): tag is string => tag !== null)
  if (tags.length === 0) return null
  return (
    <div className="mt-2 flex flex-wrap gap-1">
      {tags.map((tag) => (
        <Badge key={tag} variant="outline" className="font-normal">
          {tag}
        </Badge>
      ))}
    </div>
  )
}

function TestDetail({ state }: { state: TestState }) {
  const { t } = useI18n()
  if (state.kind === 'running') {
    return (
      <p role="status" className="flex items-center gap-2 text-muted-foreground text-sm">
        <Loader2 className="size-4 animate-spin" />
        {t.model.checking}
      </p>
    )
  }
  return (
    <ul role="status" className="flex flex-col gap-1.5">
      <ProbeLine label={t.model.probe.reply} probe={state.result.reply} />
      <ProbeLine label={t.model.probe.tools} probe={state.result.tools} />
    </ul>
  )
}

function ProbeLine({ label, probe }: { label: string; probe: LlmProbe | null }) {
  const { t, say } = useI18n()
  const tone = probe === null ? 'text-muted-foreground' : probe.ok ? 'text-success' : 'text-destructive'
  const Icon = probe === null ? XCircle : probe.ok ? CheckCircle2 : XCircle
  const text = probe === null ? t.model.probeSkipped : probe.ok ? t.model.probeOk(probe.ms) : say(probe.error)
  return (
    <li className={cn('flex items-start gap-2 text-sm', tone)}>
      <Icon className="mt-0.5 size-4 shrink-0" />
      <span className="w-20 shrink-0 font-medium">{label}</span>
      <span className="min-w-0 break-words">{text}</span>
    </li>
  )
}

function keyText(c: LlmConnection, t: Messages): string {
  if (c.keySource === 'stored') return t.model.keyState.stored(c.keyHint)
  if (c.keySource === 'env') return t.model.keyState.env
  return c.provider === CUSTOM_PROVIDER ? t.model.keyState.notNeeded : t.model.keyState.none
}

function formatTokens(n: number): string {
  if (n >= 1_000_000) return `${Number((n / 1_000_000).toFixed(1))}M`
  if (n >= 1000) return `${Number((n / 1000).toFixed(1))}K`
  return String(n)
}
