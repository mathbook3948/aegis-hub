import { type CSSProperties, type ReactNode, type Ref, useCallback, useRef } from 'react'
import { useVirtualizer } from '@tanstack/react-virtual'
import { LoaderCircle } from 'lucide-react'
import { ErrorText } from '@renderer/components/page'
import { ScrollArea } from '@renderer/components/ui/scroll-area'
import { TableBody, TableCell, TableHeader, TableRow } from '@renderer/components/ui/table'
import { useI18n } from '@renderer/i18n'
import type { CursorList } from '@renderer/lib/hooks'
import { cn } from '@renderer/lib/utils'

export interface RowMeasure {
  ref: (element: Element | null) => void
  'data-index': number
}

const NEAR_END = 10
const LIST_GAP = 8
export const TAB_HEIGHT = 'max(16rem, calc(100svh - 30rem))'

function useVirtualRows<T>(list: CursorList<T>, estimate: number, getKey: (item: T) => string | number, gap = 0) {
  const viewport = useRef<HTMLDivElement>(null)
  const virtualizer = useVirtualizer({
    count: list.items.length,
    getScrollElement: () => viewport.current,
    estimateSize: () => estimate,
    overscan: 8,
    gap,
    getItemKey: (index) => {
      const item = list.items[index]
      return item === undefined ? index : getKey(item)
    }
  })
  const rows = virtualizer.getVirtualItems()
  const { loadMore } = list
  const nearEnd = useCallback(
    (sentinel: HTMLElement | null) => {
      if (!sentinel) return
      const observer = new IntersectionObserver(([entry]) => entry.isIntersecting && loadMore(), {
        root: sentinel.closest('[data-slot="scroll-area-viewport"]'),
        rootMargin: `0px 0px ${NEAR_END * estimate}px 0px`
      })
      observer.observe(sentinel)
      return () => observer.disconnect()
    },
    [loadMore, estimate]
  )
  const top = rows[0]?.start ?? 0
  const bottom = Math.max(0, virtualizer.getTotalSize() - (rows.at(-1)?.end ?? 0))
  const measure = (index: number): RowMeasure => ({ ref: virtualizer.measureElement, 'data-index': index })
  return { viewport, rows, top, bottom, measure, nearEnd }
}

export function VirtualTable<T>({
  list,
  head,
  colSpan,
  empty,
  renderRow,
  getKey,
  estimate = 41,
  maxHeight = TAB_HEIGHT,
  fixed = false,
  className
}: {
  list: CursorList<T>
  head: ReactNode
  colSpan: number
  empty: string
  renderRow: (item: T, measure: RowMeasure) => ReactNode
  getKey: (item: T) => string | number
  estimate?: number
  maxHeight?: CSSProperties['maxHeight']
  fixed?: boolean
  className?: string
}) {
  const { t } = useI18n()
  const { viewport, rows, top, bottom, measure, nearEnd } = useVirtualRows(list, estimate, getKey)
  return (
    <>
      <ErrorText error={list.error} />
      <ScrollArea
        viewportRef={viewport}
        viewportStyle={{ maxHeight }}
        viewportClassName="[&>div]:block!"
        className={className}
      >
        <table data-slot="table" className={cn('w-full caption-bottom text-sm', fixed && 'table-fixed')}>
          <TableHeader className="sticky top-0 z-10 bg-card shadow-[inset_0_-1px_0_var(--border)] [&_tr]:border-b-0">
            {head}
          </TableHeader>
          <TableBody>
            {list.items.length === 0 ? (
              <TableRow className="hover:bg-transparent">
                <TableCell colSpan={colSpan} className="h-24 text-center text-muted-foreground">
                  {list.page === null && list.error === null ? '' : empty}
                </TableCell>
              </TableRow>
            ) : (
              <>
                {top > 0 && <tr aria-hidden style={{ height: top }} />}
                {rows.map((virtual) => {
                  const item = list.items[virtual.index]
                  return item === undefined ? null : renderRow(item, measure(virtual.index))
                })}
                {bottom > 0 && <tr aria-hidden style={{ height: bottom }} />}
                {list.hasMore && list.error === null && (
                  <TableRow key={`${list.items.length}:${list.loading}`} ref={nearEnd} className="hover:bg-transparent">
                    <TableCell colSpan={colSpan} className="h-10 text-center text-muted-foreground text-xs">
                      <LoadingMore label={t.common.loadingMore} />
                    </TableCell>
                  </TableRow>
                )}
              </>
            )}
          </TableBody>
        </table>
      </ScrollArea>
    </>
  )
}

export function VirtualList<T>({
  list,
  empty,
  renderItem,
  getKey,
  estimate = 40,
  gap = LIST_GAP,
  maxHeight = '24rem',
  className
}: {
  list: CursorList<T>
  empty: string
  renderItem: (item: T, measure: RowMeasure) => ReactNode
  getKey: (item: T) => string | number
  estimate?: number
  gap?: number
  maxHeight?: CSSProperties['maxHeight']
  className?: string
}) {
  const { t } = useI18n()
  const { viewport, rows, top, bottom, measure, nearEnd } = useVirtualRows(list, estimate, getKey, gap)
  return (
    <>
      <ErrorText error={list.error} />
      {list.page !== null && list.items.length === 0 ? (
        <p className="text-muted-foreground text-sm">{empty}</p>
      ) : (
        <ScrollArea
          viewportRef={viewport}
          viewportStyle={{ maxHeight }}
          viewportClassName="[&>div]:block!"
          className={className}
        >
          <ol className="flex flex-col" style={{ gap, paddingTop: top, paddingBottom: bottom }}>
            {rows.map((virtual) => {
              const value = list.items[virtual.index]
              return value === undefined ? null : renderItem(value, measure(virtual.index))
            })}
          </ol>
          {list.hasMore && list.error === null && (
            <LoadingMore
              key={`${list.items.length}:${list.loading}`}
              ref={nearEnd}
              label={t.common.loadingMore}
              className="py-2"
            />
          )}
        </ScrollArea>
      )}
    </>
  )
}

function LoadingMore({ label, className, ref }: { label: string; className?: string; ref?: Ref<HTMLSpanElement> }) {
  return (
    <span ref={ref} className={cn('flex items-center justify-center gap-2 text-muted-foreground text-xs', className)}>
      <LoaderCircle className="size-3.5 animate-spin" />
      {label}
    </span>
  )
}
