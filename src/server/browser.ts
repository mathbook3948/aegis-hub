import type { BrowseJob, BrowseReply, BrowseRequest, BrowseResult } from '@shared/protocol'

export type Browse = (job: BrowseJob, signal?: AbortSignal) => Promise<BrowseResult>

type Post = (request: BrowseRequest) => void

const GRACE_MS = 5000

export class MainBrowser {
  private nextId = 1
  private readonly pending = new Map<number, { resolve(result: BrowseResult): void; reject(error: Error): void }>()

  constructor(private readonly post: Post) {}

  answer(reply: BrowseReply): void {
    const waiter = this.pending.get(reply.id)
    if (!waiter) return
    this.pending.delete(reply.id)
    if (reply.ok) waiter.resolve(reply.result)
    else waiter.reject(new Error(reply.error))
  }

  readonly browse: Browse = (job, signal) => {
    signal?.throwIfAborted()
    const id = this.nextId++
    return new Promise((resolve, reject) => {
      const finish = () => {
        clearTimeout(timer)
        signal?.removeEventListener('abort', onAbort)
        this.pending.delete(id)
      }
      const onAbort = () => {
        finish()
        this.post({ type: 'browse-cancel', id })
        reject(signal?.reason)
      }
      const timer = setTimeout(() => {
        finish()
        this.post({ type: 'browse-cancel', id })
        reject(new Error('the browser did not answer'))
      }, job.timeoutMs + GRACE_MS)
      signal?.addEventListener('abort', onAbort, { once: true })
      this.pending.set(id, {
        resolve: (result) => {
          finish()
          resolve(result)
        },
        reject: (error) => {
          finish()
          reject(error)
        }
      })
      this.post({ type: 'browse', id, job })
    })
  }
}
