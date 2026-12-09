import { safeStorage } from 'electron'
import type { KeyStorage, SecretReply, SecretRequest } from '@shared/protocol'

export function isSecretRequest(value: unknown): value is SecretRequest {
  return typeof value === 'object' && value !== null && (value as { type?: unknown }).type === 'secret'
}

export async function keyStorage(): Promise<KeyStorage> {
  if (!(await safeStorage.isAsyncEncryptionAvailable())) return 'unavailable'
  if (process.platform === 'linux' && safeStorage.getSelectedStorageBackend() === 'basic_text') return 'basic'
  return 'os'
}

export async function answerSecret(request: SecretRequest): Promise<SecretReply> {
  try {
    if (request.op === 'status') return { type: 'secret', id: request.id, ok: true, text: await keyStorage() }
    if ((await keyStorage()) === 'unavailable') throw new Error('this system offers no way to encrypt secrets')
    const text =
      request.op === 'encrypt'
        ? (await safeStorage.encryptStringAsync(request.text)).toString('base64')
        : (await safeStorage.decryptStringAsync(Buffer.from(request.text, 'base64'))).result
    return { type: 'secret', id: request.id, ok: true, text }
  } catch (error) {
    return { type: 'secret', id: request.id, ok: false, error: error instanceof Error ? error.message : String(error) }
  }
}
