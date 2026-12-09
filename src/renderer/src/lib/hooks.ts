import { useEffect, useState } from 'react'
import type { EventName, ServerEvents } from '@shared/api'
import { server } from './server'

export function useServerEvent<E extends EventName>(event: E): ServerEvents[E] | null {
  const [value, setValue] = useState<ServerEvents[E] | null>(null)
  useEffect(() => server.on(event, setValue), [event])
  return value
}
