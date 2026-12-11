import { Bug, Coins, ListChecks } from 'lucide-react'
import type { ScanDetail, ScanSummary } from '@shared/api'
import { CheckCounts, SEVERITIES, SeverityCounts, StatCard } from '@renderer/components/page'
import { useI18n } from '@renderer/i18n'

export function WorkStats({ summary, detail }: { summary: ScanSummary | null; detail: ScanDetail | null }) {
  const { t, locale } = useI18n()
  const usage = detail?.usage
  const tokens = usage ? usage.inputTokens + usage.cacheReadTokens + usage.outputTokens : 0
  const findings = summary ? SEVERITIES.reduce((sum, s) => sum + summary.stats.findings[s], 0) : 0
  return (
    <div className="mb-4 grid grid-cols-3 gap-3">
      <StatCard
        label={t.scans.checks}
        value={summary ? Object.values(summary.stats.checks).reduce((a, b) => a + b, 0) : 0}
        icon={ListChecks}
      >
        {summary && <CheckCounts checks={summary.stats.checks} />}
      </StatCard>
      <StatCard label={t.scans.findings} value={findings} icon={Bug} tone={findings ? 'danger' : undefined}>
        {summary && findings > 0 && <SeverityCounts findings={summary.stats.findings} />}
      </StatCard>
      <StatCard label={t.scans.tokens} value={tokens.toLocaleString(locale)} icon={Coins}>
        {usage &&
          t.scans.tokenSplit(
            (usage.inputTokens + usage.cacheReadTokens).toLocaleString(locale),
            usage.outputTokens.toLocaleString(locale)
          )}
      </StatCard>
    </div>
  )
}
