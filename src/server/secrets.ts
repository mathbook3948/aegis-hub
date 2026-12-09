import type { KeyStorage, SecretReply, SecretRequest } from '@shared/protocol'

export interface Secrets {
  status(): Promise<KeyStorage>
  encrypt(text: string): Promise<string>
  decrypt(text: string): Promise<string>
}

type Post = (request: SecretRequest) => void

const TIMEOUT_MS = 5000

export class MainSecrets implements Secrets {
  private nextId = 1
  private readonly pending = new Map<number, { resolve(text: string): void; reject(error: Error): void }>()

  constructor(private readonly post: Post) {}

  answer(reply: SecretReply): void {
    const waiter = this.pending.get(reply.id)
    if (!waiter) return
    this.pending.delete(reply.id)
    if (reply.ok) waiter.resolve(reply.text)
    else waiter.reject(new Error(reply.error))
  }

  async status(): Promise<KeyStorage> {
    return (await this.ask({ op: 'status' })) as KeyStorage
  }

  encrypt(text: string): Promise<string> {
    return this.ask({ op: 'encrypt', text })
  }

  decrypt(text: string): Promise<string> {
    return this.ask({ op: 'decrypt', text })
  }

  private ask(request: { op: 'status' } | { op: 'encrypt' | 'decrypt'; text: string }): Promise<string> {
    const id = this.nextId++
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        this.pending.delete(id)
        reject(new Error('the main process did not answer the secret request'))
      }, TIMEOUT_MS)
      this.pending.set(id, {
        resolve: (text) => {
          clearTimeout(timer)
          resolve(text)
        },
        reject: (error) => {
          clearTimeout(timer)
          reject(error)
        }
      })
      this.post({ type: 'secret', id, ...request })
    })
  }
}
