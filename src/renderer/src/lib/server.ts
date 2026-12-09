import type { EventName, MethodName, ParamsOf, ResultOf, ServerEvents } from '@shared/api'

export const server = {
  call<M extends MethodName>(method: M, ...args: ParamsOf<M> extends void ? [] : [ParamsOf<M>]): Promise<ResultOf<M>> {
    return window.bridge.invoke(method, args[0]) as Promise<ResultOf<M>>
  },
  on<E extends EventName>(event: E, listener: (payload: ServerEvents[E]) => void): () => void {
    return window.bridge.on(event, listener as (p: unknown) => void)
  }
}
