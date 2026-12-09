import type { KeyStorage, SecretReply, SecretRequest } from '@shared/protocol'
import { AppError } from '@shared/i18n/errors'
import { message } from '@shared/i18n/messages'

export interface Decrypted {
  text: string
  reencrypt: boolean
}

export interface Secrets {
  status(): Promise<KeyStorage>
  encrypt(text: string): Promise<string>
  decrypt(text: string): Promise<Decrypted>
}

export class SecretTimeoutError extends AppError {}

type Post = (request: SecretRequest) => void

const STATUS_TIMEOUT_MS = 5000
const CRYPTO_TIMEOUT_MS = 120_000

export class MainSecrets implements Secrets {
  private nextId = 1
  private readonly pending = new Map<number, { resolve(reply: Decrypted): void; reject(error: Error): void }>()

  constructor(private readonly post: Post) {}

  answer(reply: SecretReply): void {
    const waiter = this.pending.get(reply.id)
    if (!waiter) return
    this.pending.delete(reply.id)
    if (reply.ok) waiter.resolve({ text: reply.text, reencrypt: reply.reencrypt === true })
    else if (reply.unavailable) waiter.reject(new AppError(message('secrets.unavailable')))
    else waiter.reject(new AppError(message('error.internal', { detail: reply.error })))
  }

  async status(): Promise<KeyStorage> {
    return (await this.ask({ op: 'status' }, STATUS_TIMEOUT_MS)).text as KeyStorage
  }

  async encrypt(text: string): Promise<string> {
    return (await this.ask({ op: 'encrypt', text }, CRYPTO_TIMEOUT_MS)).text
  }

  decrypt(text: string): Promise<Decrypted> {
    return this.ask({ op: 'decrypt', text }, CRYPTO_TIMEOUT_MS)
  }

  private ask(
    request: { op: 'status' } | { op: 'encrypt' | 'decrypt'; text: string },
    timeoutMs: number
  ): Promise<Decrypted> {
    const id = this.nextId++
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        this.pending.delete(id)
        reject(new SecretTimeoutError(message('secrets.timeout')))
      }, timeoutMs)
      this.pending.set(id, {
        resolve: (reply) => {
          clearTimeout(timer)
          resolve(reply)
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
