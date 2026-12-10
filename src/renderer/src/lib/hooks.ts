import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from 'react'
import { type EventName, MAX_PAGE_SIZE, PAGE_SIZE, type Page, type PageParams, type ServerEvents } from '@shared/api'
import { server } from './server'

const lastEvents: Partial<ServerEvents> = {}

export function useServerEvent<E extends EventName>(event: E): ServerEvents[E] | null {
  const subscribe = useCallback(
    (notify: () => void) =>
      server.on(event, (payload) => {
        lastEvents[event] = payload
        notify()
      }),
    [event]
  )
  return useSyncExternalStore(subscribe, () => lastEvents[event] ?? null)
}

const lastActivity = new Map<number, ServerEvents['scan.activity']>()

export function useScanActivity(scanId: number): ServerEvents['scan.activity'] | null {
  const subscribe = useCallback(
    (notify: () => void) =>
      server.on('scan.activity', (payload) => {
        lastActivity.set(payload.scanId, payload)
        if (payload.scanId === scanId) notify()
      }),
    [scanId]
  )
  return useSyncExternalStore(subscribe, () => lastActivity.get(scanId) ?? null)
}

function useLoad(reload: () => Promise<void>, refreshOn: EventName | readonly EventName[] | undefined): void {
  useEffect(() => {
    void reload()
    const events = refreshOn === undefined ? [] : typeof refreshOn === 'string' ? [refreshOn] : refreshOn
    const offs = events.map((event) => server.on(event, () => void reload()))
    return () => {
      for (const off of offs) off()
    }
  }, [reload, refreshOn])
}

export interface Query<T> {
  data: T | null
  error: unknown
  reload: () => Promise<void>
}

export function useQuery<T>(load: () => Promise<T>, refreshOn?: EventName): Query<T> {
  const [data, setData] = useState<T | null>(null)
  const [error, setError] = useState<unknown>(null)
  const latest = useRef(0)

  const reload = useCallback(() => {
    const request = ++latest.current
    return load()
      .then((next) => {
        if (request !== latest.current) return
        setData(next)
        setError(null)
      })
      .catch((e: unknown) => {
        if (request === latest.current) setError(e)
      })
  }, [load])

  useLoad(reload, refreshOn)

  return { data, error, reload }
}

export function usePolling(reload: () => Promise<void>, active: boolean, everyMs: number): void {
  useEffect(() => {
    if (!active) return
    let timer: ReturnType<typeof setTimeout> | undefined
    let stopped = false
    const tick = () => {
      timer = setTimeout(() => {
        void reload().finally(() => {
          if (!stopped) tick()
        })
      }, everyMs)
    }
    tick()
    return () => {
      stopped = true
      clearTimeout(timer)
    }
  }, [reload, active, everyMs])
}

export interface CursorList<T, P extends Page<T> = Page<T>> {
  items: T[]
  page: P | null
  error: unknown
  hasMore: boolean
  loading: boolean
  loadMore: () => void
  reload: () => Promise<void>
}

interface CursorState<T, P> {
  items: T[]
  next: string | null
  page: P | null
}

export function useCursorList<T, P extends Page<T> = Page<T>>(
  load: (params: PageParams) => Promise<P>,
  refreshOn?: EventName | readonly EventName[]
): CursorList<T, P> {
  const [state, setState] = useState<CursorState<T, P>>({ items: [], next: null, page: null })
  const [error, setError] = useState<unknown>(null)
  const [loading, setLoading] = useState(false)
  const current = useRef(state)
  const generation = useRef(0)
  const busy = useRef(false)
  const source = useRef(load)

  const commit = useCallback((next: CursorState<T, P>) => {
    current.current = next
    setState(next)
  }, [])

  const reload = useCallback(async () => {
    const request = ++generation.current
    if (source.current !== load) {
      source.current = load
      commit({ items: [], next: null, page: null })
    }
    const wanted = () => Math.max(current.current.items.length, PAGE_SIZE)
    const limit = Math.min(wanted(), MAX_PAGE_SIZE)
    try {
      let page = await load({ limit })
      if (request !== generation.current) return
      const items = [...page.items]
      while (page.next !== null && items.length < wanted()) {
        page = await load({ cursor: page.next, limit })
        if (request !== generation.current) return
        items.push(...page.items)
      }
      if (request !== generation.current) return
      commit({ items, next: page.next, page })
      setError(null)
    } catch (e) {
      if (request === generation.current) setError(e)
    }
  }, [load, commit])

  const loadMore = useCallback(() => {
    const { next } = current.current
    if (next === null || busy.current) return
    busy.current = true
    setLoading(true)
    const request = generation.current
    load({ cursor: next })
      .then((page) => {
        if (request !== generation.current || current.current.next !== next) return
        commit({ items: [...current.current.items, ...page.items], next: page.next, page })
      })
      .catch((e: unknown) => {
        if (request === generation.current) setError(e)
      })
      .finally(() => {
        busy.current = false
        setLoading(false)
      })
  }, [load, commit])

  useLoad(reload, refreshOn)

  return { items: state.items, page: state.page, error, hasMore: state.next !== null, loading, loadMore, reload }
}

export function staticList<T>(items: T[]): CursorList<T> {
  return { items, page: null, error: null, hasMore: false, loading: false, loadMore: noop, reload: resolved }
}

const noop = () => {}
const resolved = () => Promise.resolve()
