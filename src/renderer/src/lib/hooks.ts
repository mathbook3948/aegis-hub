import { useCallback, useEffect, useRef, useState } from 'react'
import type { EventName, ServerEvents } from '@shared/api'
import { server } from './server'

export function useServerEvent<E extends EventName>(event: E): ServerEvents[E] | null {
  const [value, setValue] = useState<ServerEvents[E] | null>(null)
  useEffect(() => server.on(event, setValue), [event])
  return value
}

export interface Query<T> {
  data: T | null
  error: string
  reload: () => Promise<void>
}

export function useQuery<T>(load: () => Promise<T>, refreshOn?: EventName): Query<T> {
  const [data, setData] = useState<T | null>(null)
  const [error, setError] = useState('')
  const latest = useRef(0)

  const reload = useCallback(() => {
    const request = ++latest.current
    return load()
      .then((next) => {
        if (request !== latest.current) return
        setData(next)
        setError('')
      })
      .catch((e: Error) => {
        if (request === latest.current) setError(e.message)
      })
  }, [load])

  useEffect(() => {
    void reload()
  }, [reload])

  useEffect(() => (refreshOn ? server.on(refreshOn, () => void reload()) : undefined), [refreshOn, reload])

  return { data, error, reload }
}
