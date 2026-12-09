import { useSyncExternalStore } from 'react'
import type { CurlResult } from '@shared/api'
import { server } from './server'

export type TestState = { kind: 'testing' } | { kind: 'done'; result: CurlResult } | { kind: 'error'; error: unknown }

const states = new Map<number, TestState>()
const listeners = new Set<() => void>()

function set(id: number, state: TestState | null): void {
  if (state === null) states.delete(id)
  else states.set(id, state)
  for (const listener of listeners) listener()
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener)
  return () => listeners.delete(listener)
}

export function useTargetTest(id: number): TestState | undefined {
  return useSyncExternalStore(subscribe, () => states.get(id))
}

export async function testTarget(id: number): Promise<void> {
  set(id, { kind: 'testing' })
  try {
    set(id, { kind: 'done', result: await server.call('target.test', { id }) })
  } catch (error) {
    set(id, { kind: 'error', error })
  }
}

export const forgetTargetTest = (id: number) => set(id, null)
