import type { AppMessage } from '@shared/i18n/messages'

export type InvokeResult = { ok: true; result: unknown } | { ok: false; error: AppMessage }

export interface BridgeApi {
  invoke(method: string, params: unknown): Promise<InvokeResult>
  on(event: string, listener: (payload: unknown) => void): () => void
  platform: string
}
