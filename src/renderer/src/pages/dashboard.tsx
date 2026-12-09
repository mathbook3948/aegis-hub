import { ArrowUpRight, Bug, CheckCircle2, Radar, Target } from 'lucide-react'
import { isActive, PageHeader, Panel, ScanStatusBadge, SeverityBadge, StatCard } from '@renderer/components/page'
import { Button } from '@renderer/components/ui/button'
import { Table, TableBody, TableCell, TableRow } from '@renderer/components/ui/table'
import { useI18n } from '@renderer/i18n'
import { isOpen, loadFindings, loadScans, loadTargets } from '@renderer/lib/data'
import { useQuery } from '@renderer/lib/hooks'
import type { Navigate } from '@renderer/lib/route'

export function Dashboard({ navigate }: { navigate: Navigate }) {
  const { t, time } = useI18n()
  const targets = useQuery(loadTargets)
  const scans = useQuery(loadScans, 'scan.updated')
  const findings = useQuery(loadFindings, 'scan.updated')

  const scanRows = scans.data ?? []
  const confirmed = (findings.data ?? []).filter((f) => f.state === 'confirmed')
  const open = confirmed.filter(isOpen)
  const fixed = confirmed.length - open.length
  const severe = open.filter((f) => f.severity === 'critical' || f.severity === 'high').length
  const active = scanRows.filter((r) => isActive(r.scan.status)).length

  const viewAll = (page: 'scans' | 'findings') => (
    <Button
      variant="ghost"
      size="sm"
      className="h-7 text-xs text-muted-foreground"
      onClick={() => navigate(page === 'scans' ? { page, scanId: null } : { page })}
    >
      {t.common.viewAll}
      <ArrowUpRight />
    </Button>
  )

  return (
    <>
      <PageHeader title={t.nav.dashboard} description={t.dashboard.description} />
      <div className="mb-6 grid grid-cols-4 gap-3">
        <StatCard label={t.dashboard.targets} value={targets.data?.length ?? 0} icon={Target}>
          {t.dashboard.targetsHint}
        </StatCard>
        <StatCard label={t.dashboard.activeScans} value={active} icon={Radar} tone={active ? 'info' : undefined}>
          {t.dashboard.scansTotal(scanRows.length)}
        </StatCard>
        <StatCard label={t.dashboard.openFindings} value={open.length} icon={Bug} tone={severe ? 'danger' : undefined}>
          {t.dashboard.severeHint(severe)}
        </StatCard>
        <StatCard label={t.dashboard.fixed} value={fixed} icon={CheckCircle2} tone={fixed ? 'success' : undefined}>
          {t.dashboard.fixedHint}
        </StatCard>
      </div>
      <div className="grid grid-cols-2 gap-4">
        <Panel title={t.dashboard.recentScans} actions={viewAll('scans')}>
          <Table>
            <TableBody>
              {scanRows.length === 0 ? (
                <EmptyRow text={t.dashboard.noScans} />
              ) : (
                scanRows.slice(0, 6).map(({ scan, target }) => (
                  <TableRow key={scan.id}>
                    <TableCell className="pl-4 font-mono text-xs text-muted-foreground">#{scan.id}</TableCell>
                    <TableCell className="max-w-48 truncate font-medium">
                      <Button
                        variant="link"
                        className="h-auto p-0 text-foreground"
                        onClick={() => navigate({ page: 'scans', scanId: scan.id })}
                      >
                        {target.value}
                      </Button>
                    </TableCell>
                    <TableCell>
                      <ScanStatusBadge status={scan.status} />
                    </TableCell>
                    <TableCell className="pr-4 text-right text-xs text-muted-foreground tabular-nums">
                      {time(scan.createdAt)}
                    </TableCell>
                  </TableRow>
                ))
              )}
            </TableBody>
          </Table>
        </Panel>
        <Panel title={t.dashboard.recentFindings} actions={viewAll('findings')}>
          <Table>
            <TableBody>
              {open.length === 0 ? (
                <EmptyRow text={t.dashboard.noFindings} />
              ) : (
                open.slice(0, 6).map((f) => (
                  <TableRow key={f.id}>
                    <TableCell className="pl-4">
                      <SeverityBadge severity={f.severity} />
                    </TableCell>
                    <TableCell className="max-w-56 truncate font-medium">
                      <Button
                        variant="link"
                        className="h-auto max-w-full p-0 text-foreground"
                        onClick={() => navigate({ page: 'findings' })}
                      >
                        <span className="truncate">{f.title}</span>
                      </Button>
                    </TableCell>
                    <TableCell className="pr-4 text-right text-xs text-muted-foreground tabular-nums">
                      {time(f.createdAt)}
                    </TableCell>
                  </TableRow>
                ))
              )}
            </TableBody>
          </Table>
        </Panel>
      </div>
    </>
  )
}

function EmptyRow({ text }: { text: string }) {
  return (
    <TableRow className="hover:bg-transparent">
      <TableCell className="h-24 text-center text-muted-foreground">{text}</TableCell>
    </TableRow>
  )
}
