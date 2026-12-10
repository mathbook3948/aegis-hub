import type { Locale } from '@renderer/i18n'
import { server } from '@renderer/lib/server'

export async function downloadFindings(targetId: number | undefined, locale: Locale): Promise<void> {
  const file = await server.call('finding.export', { targetId, locale })
  const url = URL.createObjectURL(new Blob([file.content], { type: file.mime }))
  const link = document.createElement('a')
  link.href = url
  link.download = file.fileName
  link.click()
  setTimeout(() => URL.revokeObjectURL(url), 1000)
}
