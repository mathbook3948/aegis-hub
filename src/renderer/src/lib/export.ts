import type { ExportFormat } from '@shared/api'
import type { Locale } from '@renderer/i18n'
import { server } from '@renderer/lib/server'

export const EXPORT_OPTIONS: { format: ExportFormat; label: string }[] = [
  { format: 'md', label: 'Markdown' },
  { format: 'csv', label: 'CSV' },
  { format: 'json', label: 'JSON' }
]

export async function downloadFindings(
  format: ExportFormat,
  targetId: number | undefined,
  locale: Locale
): Promise<void> {
  const file = await server.call('finding.export', { format, targetId, locale })
  const url = URL.createObjectURL(new Blob([file.content], { type: file.mime }))
  const link = document.createElement('a')
  link.href = url
  link.download = file.fileName
  link.click()
  setTimeout(() => URL.revokeObjectURL(url), 1000)
}
