import { safeStorage } from 'electron'
import type { KeyStorage, SecretReply, SecretRequest } from '@shared/protocol'

export function isSecretRequest(value: unknown): value is SecretRequest {
  return typeof value === 'object' && value !== null && (value as { type?: unknown }).type === 'secret'
}

export async function keyStorage(): Promise<KeyStorage> {
  if (!(await safeStorage.isAsyncEncryptionAvailable())) return 'unavailable'
  if (process.platform !== 'linux') return 'os'
  const backend = safeStorage.getSelectedStorageBackend()
  return backend === 'basic_text' || backend === 'unknown' ? 'basic' : 'os'
}

export async function answerSecret(request: SecretRequest): Promise<SecretReply> {
  try {
    if (request.op === 'status') return { type: 'secret', id: request.id, ok: true, text: await keyStorage() }
    if ((await keyStorage()) === 'unavailable') {
      return { type: 'secret', id: request.id, ok: false, error: 'no way to encrypt secrets', unavailable: true }
    }
    if (request.op === 'encrypt') {
      const text = (await safeStorage.encryptStringAsync(request.text)).toString('base64')
      return { type: 'secret', id: request.id, ok: true, text }
    }
    if (request.op !== 'decrypt') throw new Error('unknown secret operation')
    const { result, shouldReEncrypt } = await safeStorage.decryptStringAsync(Buffer.from(request.text, 'base64'))
    return { type: 'secret', id: request.id, ok: true, text: result, reencrypt: shouldReEncrypt }
  } catch (error) {
    return { type: 'secret', id: request.id, ok: false, error: error instanceof Error ? error.message : String(error) }
  }
}
