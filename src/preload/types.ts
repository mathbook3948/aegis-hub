export interface BridgeApi {
  invoke(method: string, params: unknown): Promise<unknown>
  on(event: string, listener: (payload: unknown) => void): () => void
  platform: string
}
