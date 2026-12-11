import { type ReactNode, useCallback, useState } from 'react'
import { Search } from 'lucide-react'
import {
  type AnyAsset,
  type AssetKind,
  type Finding,
  HTTP_STATUS_CLASSES,
  type HttpStatusClass,
  type PageParams,
  type Target,
  type TlsAsset
} from '@shared/api'
import {
  ErrorText,
  FindingStatus,
  LinkRow,
  Panel,
  SelectField,
  SeverityBadge,
  type Tone,
  ToneBadge
} from '@renderer/components/page'
import { Badge } from '@renderer/components/ui/badge'
import { Input } from '@renderer/components/ui/input'
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from '@renderer/components/ui/sheet'
import { TableCell, TableHead, TableRow } from '@renderer/components/ui/table'
import { ToggleGroup, ToggleGroupItem } from '@renderer/components/ui/toggle-group'
import { VirtualTable } from '@renderer/components/virtual-list'
import { useI18n } from '@renderer/i18n'
import { useCursorList, useQuery } from '@renderer/lib/hooks'
import { server } from '@renderer/lib/server'

const KINDS: Record<Target['kind'], AssetKind[]> = { url: ['url', 'tls'], host: ['url', 'port', 'tls'] }

type StatusFilter = HttpStatusClass | 'all'

export function TargetAssets({ target, onSelectFinding }: { target: Target; onSelectFinding: (id: number) => void }) {
  const { t } = useI18n()
  const [kind, setKind] = useState<AssetKind>('url')
  const [query, setQuery] = useState('')
  const [status, setStatus] = useState<StatusFilter>('all')
  const [open, setOpen] = useState<AnyAsset | null>(null)
  const loadCounts = useCallback(() => server.call('target.assetCounts', { id: target.id }), [target.id])
  const counts = useQuery(loadCounts, 'scan.updated')
  const label: Record<AssetKind, string> = { url: t.targets.urls, port: t.targets.ports, tls: t.targets.tls }
  const selectFinding = (id: number) => {
    setOpen(null)
    onSelectFinding(id)
  }

  return (
    <Panel fill>
      <div className="flex flex-wrap items-center gap-3 border-b p-3">
        <ToggleGroup
          type="single"
          variant="outline"
          aria-label={t.targets.assetKinds}
          value={kind}
          onValueChange={(next) => next && setKind(next as AssetKind)}
        >
          {KINDS[target.kind].map((k) => (
            <ToggleGroupItem key={k} value={k} className="gap-1.5 px-3">
              {label[k]}
              <span className="text-muted-foreground tabular-nums">{counts.data?.[k] ?? 0}</span>
            </ToggleGroupItem>
          ))}
        </ToggleGroup>
        {kind === 'url' && (
          <>
            <div className="relative w-64">
              <Search className="absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-muted-foreground" />
              <Input
                aria-label={t.targets.searchPaths}
                className="pl-8"
                placeholder={t.targets.searchPaths}
                value={query}
                onChange={(e) => setQuery(e.target.value)}
              />
            </div>
            <SelectField
              label={t.targets.httpStatus}
              value={status}
              className="w-44"
              onChange={setStatus}
              options={[
                { value: 'all', label: t.common.allStatuses },
                ...HTTP_STATUS_CLASSES.map((c) => ({ value: c, label: t.targets.statusClass[c] }))
              ]}
            />
          </>
        )}
      </div>
      <ErrorText error={counts.error} />
      {kind === 'url' && <UrlTable target={target} query={query.trim()} status={status} onOpen={setOpen} />}
      {kind === 'port' && <PortTable targetId={target.id} onOpen={setOpen} />}
      {kind === 'tls' && <TlsTable targetId={target.id} onOpen={setOpen} />}
      <AssetSheet target={target} asset={open} onClose={() => setOpen(null)} onSelectFinding={selectFinding} />
    </Panel>
  )
}

function useAssets(targetId: number, kind: AssetKind, query = '', status: StatusFilter = 'all') {
  const load = useCallback(
    (params: PageParams) => server.call('target.assets', { ...params, id: targetId, kind, query, status }),
    [targetId, kind, query, status]
  )
  return useCursorList<AnyAsset>(load, 'scan.updated')
}

function displayPath(target: Target, url: string): string {
  const base = target.kind === 'url' ? new URL(target.value).origin : `https://${target.host}`
  return url.startsWith(`${base}/`) ? url.slice(base.length) : url
}

function UrlTable({
  target,
  query,
  status,
  onOpen
}: {
  target: Target
  query: string
  status: StatusFilter
  onOpen: (asset: AnyAsset) => void
}) {
  const { t, time } = useI18n()
  const urls = useAssets(target.id, 'url', query, status)
  const filtered = query !== '' || status !== 'all'
  return (
    <VirtualTable
      list={urls}
      colSpan={6}
      empty={filtered ? t.targets.noMatchingUrls : t.targets.noUrls}
      getKey={(asset) => asset.id}
      head={
        <TableRow>
          <TableHead className="w-24 pl-4">{t.targets.method}</TableHead>
          <TableHead>{t.targets.path}</TableHead>
          <TableHead className="w-20">{t.targets.httpStatus}</TableHead>
          <TableHead className="w-20">{t.targets.linkedFindings}</TableHead>
          <TableHead className="hidden w-28 lg:table-cell">{t.targets.seenBy}</TableHead>
          <TableHead className="w-40 pr-4">{t.targets.lastSeen}</TableHead>
        </TableRow>
      }
      renderRow={(asset, measure) =>
        asset.kind === 'url' && (
          <LinkRow
            key={asset.id}
            measure={measure}
            open={() => onOpen(asset)}
            label={t.targets.assetDetailsLabel(`${asset.detail.method} ${asset.detail.url}`)}
          >
            <TableCell className="pl-4">
              <Badge variant="outline" className="font-mono">
                {asset.detail.method}
              </Badge>
            </TableCell>
            <TableCell className="truncate font-mono text-xs" title={asset.detail.url}>
              {displayPath(target, asset.detail.url)}
            </TableCell>
            <TableCell>
              <HttpStatus status={asset.detail.status} />
            </TableCell>
            <TableCell className="tabular-nums">
              {asset.findings > 0 ? (
                <ToneBadge tone="danger">{asset.findings}</ToneBadge>
              ) : (
                <span className="text-muted-foreground">-</span>
              )}
            </TableCell>
            <TableCell className="hidden truncate font-mono text-xs lg:table-cell">{asset.detail.tool}</TableCell>
            <TableCell className="truncate pr-4 text-xs text-muted-foreground tabular-nums">
              {time(asset.lastSeenAt)}
            </TableCell>
          </LinkRow>
        )
      }
    />
  )
}

function PortTable({ targetId, onOpen }: { targetId: number; onOpen: (asset: AnyAsset) => void }) {
  const { t, time } = useI18n()
  const ports = useAssets(targetId, 'port')
  return (
    <VirtualTable
      list={ports}
      colSpan={3}
      empty={t.targets.noPorts}
      getKey={(asset) => asset.id}
      head={
        <TableRow>
          <TableHead className="w-24 pl-4">{t.targets.port}</TableHead>
          <TableHead>{t.targets.banner}</TableHead>
          <TableHead className="w-40 pr-4">{t.targets.lastSeen}</TableHead>
        </TableRow>
      }
      renderRow={(asset, measure) =>
        asset.kind === 'port' && (
          <LinkRow
            key={asset.id}
            measure={measure}
            open={() => onOpen(asset)}
            label={t.targets.assetDetailsLabel(t.targets.portTitle(asset.detail.port))}
          >
            <TableCell className="pl-4 font-mono">{asset.detail.port}</TableCell>
            <TableCell className="truncate font-mono text-xs" title={asset.detail.banner}>
              {asset.detail.banner || <span className="text-muted-foreground">-</span>}
            </TableCell>
            <TableCell className="truncate pr-4 text-xs text-muted-foreground tabular-nums">
              {time(asset.lastSeenAt)}
            </TableCell>
          </LinkRow>
        )
      }
    />
  )
}

function TlsTable({ targetId, onOpen }: { targetId: number; onOpen: (asset: AnyAsset) => void }) {
  const { t } = useI18n()
  const tls = useAssets(targetId, 'tls')
  return (
    <VirtualTable
      list={tls}
      colSpan={4}
      empty={t.targets.noTls}
      getKey={(asset) => asset.id}
      head={
        <TableRow>
          <TableHead className="w-24 pl-4">{t.targets.port}</TableHead>
          <TableHead className="w-32">{t.targets.protocol}</TableHead>
          <TableHead>{t.targets.certificate}</TableHead>
          <TableHead className="w-40 pr-4">{t.targets.expires}</TableHead>
        </TableRow>
      }
      renderRow={(asset, measure) =>
        asset.kind === 'tls' && (
          <LinkRow
            key={asset.id}
            measure={measure}
            open={() => onOpen(asset)}
            label={t.targets.assetDetailsLabel(t.targets.tlsTitle(asset.detail.port))}
          >
            <TableCell className="pl-4 font-mono">{asset.detail.port}</TableCell>
            <TableCell className="truncate text-xs">
              {asset.detail.protocol ?? asset.detail.versions.join(', ')}
            </TableCell>
            <TableCell>
              <TlsSubject detail={asset.detail} />
            </TableCell>
            <TableCell className="pr-4">
              <DaysLeft detail={asset.detail} />
            </TableCell>
          </LinkRow>
        )
      }
    />
  )
}

function statusTone(status: number): Tone {
  if (status >= 500) return 'danger'
  if (status >= 400) return 'warning'
  if (status >= 300) return 'info'
  return 'success'
}

function HttpStatus({ status }: { status: number | null }) {
  return status === null ? (
    <span className="text-muted-foreground">-</span>
  ) : (
    <ToneBadge tone={statusTone(status)}>{status}</ToneBadge>
  )
}

function DaysLeft({ detail }: { detail: TlsAsset }) {
  const { t } = useI18n()
  if (detail.daysLeft === null) return <span className="text-muted-foreground">-</span>
  const tone = detail.daysLeft < 0 ? 'danger' : detail.daysLeft < 30 ? 'warning' : 'muted'
  return <ToneBadge tone={tone}>{t.targets.daysLeft(detail.daysLeft)}</ToneBadge>
}

function TlsSubject({ detail }: { detail: TlsAsset }) {
  const { t } = useI18n()
  return (
    <span className="flex min-w-0 items-center gap-2">
      <span className="truncate text-xs" title={detail.subject ?? undefined}>
        {detail.subject ?? '-'}
      </span>
      {detail.selfSigned && <ToneBadge tone="warning">{t.targets.selfSigned}</ToneBadge>}
      {detail.authorized === false && !detail.selfSigned && <ToneBadge tone="danger">{t.targets.untrusted}</ToneBadge>}
      {detail.authorized === true && <ToneBadge tone="success">{t.targets.trusted}</ToneBadge>}
    </span>
  )
}

function AssetSheet({
  target,
  asset,
  onClose,
  onSelectFinding
}: {
  target: Target
  asset: AnyAsset | null
  onClose: () => void
  onSelectFinding: (id: number) => void
}) {
  return (
    <Sheet open={asset !== null} onOpenChange={(next) => !next && onClose()}>
      <SheetContent className="w-full overflow-y-auto sm:max-w-xl">
        {asset && <AssetBody target={target} asset={asset} onSelectFinding={onSelectFinding} />}
      </SheetContent>
    </Sheet>
  )
}

function AssetBody({
  target,
  asset,
  onSelectFinding
}: {
  target: Target
  asset: AnyAsset
  onSelectFinding: (id: number) => void
}) {
  const { t, time } = useI18n()
  const title =
    asset.kind === 'url'
      ? `${asset.detail.method} ${displayPath(target, asset.detail.url)}`
      : asset.kind === 'port'
        ? t.targets.portTitle(asset.detail.port)
        : t.targets.tlsTitle(asset.detail.port)
  return (
    <>
      <SheetHeader className="border-b">
        <SheetTitle className="pr-6 font-mono text-base leading-snug break-all">{title}</SheetTitle>
        <SheetDescription>
          {t.targets.firstSeen} {time(asset.firstSeenAt)}, {t.targets.lastSeen} {time(asset.lastSeenAt)}
        </SheetDescription>
      </SheetHeader>
      <div className="flex flex-col gap-5 px-4 pb-6">
        <dl className="grid grid-cols-[8rem_1fr] gap-x-4 gap-y-3 text-sm">
          {asset.kind === 'url' && (
            <>
              <Row label={t.targets.fullUrl}>
                <span className="font-mono text-xs break-all">{asset.detail.url}</span>
              </Row>
              <Row label={t.targets.httpStatus}>
                <HttpStatus status={asset.detail.status} />
              </Row>
              <Row label={t.targets.seenBy}>
                <span className="font-mono text-xs">{asset.detail.tool}</span>
              </Row>
              {asset.detail.params && (
                <Row label={t.targets.params}>
                  <span className="font-mono text-xs break-all">{asset.detail.params.join(', ')}</span>
                </Row>
              )}
              {asset.detail.source && (
                <Row label={t.targets.foundIn}>
                  <span className="font-mono text-xs break-all">{asset.detail.source}</span>
                </Row>
              )}
            </>
          )}
          {asset.kind === 'port' && (
            <Row label={t.targets.banner}>
              <span className="font-mono text-xs break-all whitespace-pre-wrap">{asset.detail.banner || '-'}</span>
            </Row>
          )}
          {asset.kind === 'tls' && (
            <>
              <Row label={t.targets.protocol}>{asset.detail.protocol ?? '-'}</Row>
              <Row label={t.targets.versions}>{asset.detail.versions.join(', ') || '-'}</Row>
              <Row label={t.targets.cipher}>
                <span className="font-mono text-xs break-all">{asset.detail.cipher ?? '-'}</span>
              </Row>
              <Row label={t.targets.subject}>
                <TlsSubject detail={asset.detail} />
              </Row>
              <Row label={t.targets.issuer}>
                <span className="break-all">{asset.detail.issuer ?? '-'}</span>
              </Row>
              <Row label={t.targets.validTo}>
                <span className="flex items-center gap-2">
                  {asset.detail.validTo ?? '-'}
                  <DaysLeft detail={asset.detail} />
                </span>
              </Row>
            </>
          )}
        </dl>
        {asset.kind === 'url' && (
          <PathFindings targetId={target.id} url={asset.detail.url} onSelectFinding={onSelectFinding} />
        )}
      </div>
    </>
  )
}

function Row({ label, children }: { label: string; children: ReactNode }) {
  return (
    <>
      <dt className="text-muted-foreground">{label}</dt>
      <dd className="min-w-0">{children}</dd>
    </>
  )
}

function PathFindings({
  targetId,
  url,
  onSelectFinding
}: {
  targetId: number
  url: string
  onSelectFinding: (id: number) => void
}) {
  const { t } = useI18n()
  const load = useCallback(
    (params: PageParams) => server.call('finding.page', { ...params, targetId, url, status: 'all' }),
    [targetId, url]
  )
  const findings = useCursorList<Finding>(load, 'scan.updated')
  return (
    <section className="flex flex-col gap-1.5">
      <h3 className="font-medium text-muted-foreground text-xs uppercase tracking-wide">{t.targets.findingsOnPath}</h3>
      <div className="overflow-hidden rounded-lg border">
        <VirtualTable
          list={findings}
          colSpan={3}
          maxHeight="22rem"
          empty={t.targets.noFindingsOnPath}
          getKey={(f) => f.id}
          head={
            <TableRow>
              <TableHead className="w-24 pl-3">{t.scans.severity}</TableHead>
              <TableHead>{t.findings.finding}</TableHead>
              <TableHead className="w-28 pr-3">{t.findings.statusColumn}</TableHead>
            </TableRow>
          }
          renderRow={(f, measure) => (
            <LinkRow
              key={f.id}
              measure={measure}
              open={() => onSelectFinding(f.id)}
              label={t.findings.detailsLabel(f.title)}
            >
              <TableCell className="pl-3">
                <SeverityBadge severity={f.severity} />
              </TableCell>
              <TableCell className="truncate" title={f.title}>
                {f.title}
              </TableCell>
              <TableCell className="pr-3">
                <FindingStatus finding={f} />
              </TableCell>
            </LinkRow>
          )}
        />
      </div>
    </section>
  )
}
