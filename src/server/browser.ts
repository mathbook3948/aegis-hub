import type { BrowseJob, BrowseReply, BrowseRequest, BrowseResult, TicketAsk } from '@shared/protocol'

export type Ticket = () => Promise<string | null>

export type Browse = (job: BrowseJob, ticket: Ticket, signal?: AbortSignal) => Promise<BrowseResult>

type Post = (request: BrowseRequest) => void

const GRACE_MS = 5000

interface Pending {
  ticket: Ticket
  resolve(result: BrowseResult): void
  reject(error: Error): void
}

export class MainBrowser {
  private nextId = 1
  private readonly pending = new Map<number, Pending>()

  constructor(private readonly post: Post) {}

  answer(reply: BrowseReply): void {
    const waiter = this.pending.get(reply.id)
    if (!waiter) return
    if (reply.ok) waiter.resolve(reply.result)
    else waiter.reject(new Error(reply.error))
  }

  askTicket(ask: TicketAsk): void {
    const waiter = this.pending.get(ask.id)
    const answer = (reason: string | null) =>
      this.post({ type: 'ticket-answer', id: ask.id, ticket: ask.ticket, ok: reason === null, reason })
    if (!waiter) {
      answer('the page call is over')
      return
    }
    waiter.ticket().then(answer, (error: unknown) => answer(error instanceof Error ? error.message : String(error)))
  }

  readonly browse: Browse = (job, ticket, signal) => {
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
        ticket,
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
