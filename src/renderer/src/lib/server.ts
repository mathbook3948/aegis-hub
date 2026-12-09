import type { EventName, MethodName, ParamsOf, ResultOf, ServerEvents } from '@shared/api'
import { AppError } from '@shared/i18n/errors'

export const server = {
  async call<M extends MethodName>(
    method: M,
    ...args: ParamsOf<M> extends void ? [] : [ParamsOf<M>]
  ): Promise<ResultOf<M>> {
    const reply = await window.bridge.invoke(method, args[0])
    if (!reply.ok) throw new AppError(reply.error)
    return reply.result as ResultOf<M>
  },
  on<E extends EventName>(event: E, listener: (payload: ServerEvents[E]) => void): () => void {
    return window.bridge.on(event, listener as (p: unknown) => void)
  }
}
