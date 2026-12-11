import type { MessagePortMain } from 'electron'
import type { MethodName, ParamsOf, ResultOf, EventName, ServerEvents } from '@shared/api'
import type { ClientMessage, ServerMessage } from '@shared/protocol'
import { AppError } from '@shared/i18n/errors'
import { type AppMessage, isAppMessage, message } from '@shared/i18n/messages'

export type Handler<M extends MethodName> = (params: ParamsOf<M>) => Promise<ResultOf<M>> | ResultOf<M>
export type HandlerMap = { [M in MethodName]: Handler<M> }

const clients = new Map<number, MessagePortMain>()

export function attachClient(clientId: number, port: MessagePortMain, handlers: HandlerMap): void {
  clients.set(clientId, port)

  port.on('message', async ({ data }) => {
    const msg = data as ClientMessage
    if (msg?.kind !== 'request') return

    const handler = handlers[msg.method as MethodName] as Handler<MethodName> | undefined
    let reply: ServerMessage
    if (!handler) {
      reply = {
        kind: 'response',
        id: msg.id,
        ok: false,
        error: message('error.unknown_method', { method: msg.method })
      }
    } else {
      try {
        const result = await handler(msg.params as never)
        reply = { kind: 'response', id: msg.id, ok: true, result }
      } catch (err) {
        reply = { kind: 'response', id: msg.id, ok: false, error: replyError(msg.method, err) }
      }
    }
    port.postMessage(reply)
  })

  port.on('close', () => clients.delete(clientId))
  port.start()
}

function replyError(method: string, err: unknown): AppMessage {
  if (err instanceof AppError) return err.detail
  if (isAppMessage(err)) return err
  console.error(`[server] ${method} failed:`, err)
  return message('error.unexpected')
}

export function broadcast<E extends EventName>(event: E, payload: ServerEvents[E]): void {
  const msg: ServerMessage = { kind: 'event', event, payload }
  for (const port of clients.values()) port.postMessage(msg)
}
