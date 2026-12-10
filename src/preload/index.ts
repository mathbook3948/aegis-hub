import { contextBridge, ipcRenderer } from 'electron'
import { IpcChannel } from '@shared/ipc'
import type { ClientMessage, ServerMessage } from '@shared/protocol'
import type { BridgeApi, InvokeResult } from './types'

type Pending = { resolve: (v: InvokeResult) => void }

let port: MessagePort | null = null
let nextId = 1
const pending = new Map<number, Pending>()
const queue: ClientMessage[] = []
const listeners = new Map<string, Set<(payload: unknown) => void>>()

ipcRenderer.on(IpcChannel.ServerPort, (event) => {
  port?.close()
  for (const [id, p] of pending) {
    p.resolve({ ok: false, error: { code: 'error.connection_reset', params: {} } })
    pending.delete(id)
  }

  port = event.ports[0]
  port.onmessage = ({ data }: MessageEvent<ServerMessage>) => {
    if (data.kind === 'response') {
      const p = pending.get(data.id)
      if (!p) return
      pending.delete(data.id)
      if (data.ok) p.resolve({ ok: true, result: data.result })
      else
        p.resolve({ ok: false, error: data.error ?? { code: 'error.internal', params: { detail: 'unknown error' } } })
    } else if (data.kind === 'event') {
      listeners.get(data.event)?.forEach((fn) => fn(data.payload))
    }
  }
  while (queue.length) port.postMessage(queue.shift())
})

if (location.protocol !== 'about:') ipcRenderer.send(IpcChannel.ServerConnect)

const api: BridgeApi = {
  invoke(method, params) {
    return new Promise((resolve) => {
      const id = nextId++
      pending.set(id, { resolve })
      const msg: ClientMessage = { kind: 'request', id, method, params }
      if (port) port.postMessage(msg)
      else queue.push(msg)
    })
  },
  on(event, listener) {
    let set = listeners.get(event)
    if (!set) listeners.set(event, (set = new Set()))
    set.add(listener)
    return () => set.delete(listener)
  },
  platform: process.platform
}

contextBridge.exposeInMainWorld('bridge', api)
