import { describe, expect, test } from 'vitest'
import type { SecretRequest } from '@shared/protocol'
import { MainSecrets } from './secrets'

describe('MainSecrets', () => {
  test('matches each reply to its request', async () => {
    const sent: SecretRequest[] = []
    const secrets = new MainSecrets((request) => sent.push(request))
    const encrypted = secrets.encrypt('sk-1')
    const status = secrets.status()
    expect(sent).toEqual([
      { type: 'secret', id: 1, op: 'encrypt', text: 'sk-1' },
      { type: 'secret', id: 2, op: 'status' }
    ])
    secrets.answer({ type: 'secret', id: 2, ok: true, text: 'os' })
    secrets.answer({ type: 'secret', id: 1, ok: true, text: 'c2stMQ==' })
    expect(await encrypted).toBe('c2stMQ==')
    expect(await status).toBe('os')
  })

  test('rejects with the error from the main process', async () => {
    const secrets = new MainSecrets(() => undefined)
    const decrypted = secrets.decrypt('broken')
    secrets.answer({ type: 'secret', id: 1, ok: false, error: 'Error while decrypting the ciphertext' })
    await expect(decrypted).rejects.toThrow(/decrypting/)
  })
})
