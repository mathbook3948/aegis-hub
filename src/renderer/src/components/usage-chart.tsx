import type { UsageDay } from '@shared/api'
import { useCallback, useState } from 'react'
import { useI18n } from '@renderer/i18n'
import { cn } from '@renderer/lib/utils'

type Series = 'inputTokens' | 'cacheReadTokens' | 'outputTokens'

const SERIES: { key: Series; fill: string; swatch: string }[] = [
  { key: 'inputTokens', fill: 'fill-[#257de0] dark:fill-[#338ced]', swatch: 'bg-[#257de0] dark:bg-[#338ced]' },
  { key: 'cacheReadTokens', fill: 'fill-[#00b894] dark:fill-[#00a888]', swatch: 'bg-[#00b894] dark:bg-[#00a888]' },
  { key: 'outputTokens', fill: 'fill-[#f47230] dark:fill-[#e76624]', swatch: 'bg-[#f47230] dark:bg-[#e76624]' }
]

const AXIS = 44
const BOTTOM = 22
const GAP = 2

export const dayTotal = (d: UsageDay) => d.inputTokens + d.cacheReadTokens + d.outputTokens

function niceMax(value: number): number {
  if (value <= 0) return 1
  const step = 10 ** Math.floor(Math.log10(value))
  for (const m of [1, 1.2, 1.5, 2, 2.5, 3, 4, 5, 6, 8, 10]) if (m * step >= value) return m * step
  return 10 * step
}

function useSize() {
  const [size, setSize] = useState({ width: 0, height: 0 })
  const ref = useCallback((node: HTMLDivElement) => {
    const observer = new ResizeObserver(([entry]) =>
      setSize({ width: Math.floor(entry.contentRect.width), height: Math.floor(entry.contentRect.height) })
    )
    observer.observe(node)
    return () => observer.disconnect()
  }, [])
  return [ref, size] as const
}

export function UsageLegend() {
  const { t } = useI18n()
  const label: Record<Series, string> = {
    inputTokens: t.dashboard.input,
    cacheReadTokens: t.dashboard.cacheRead,
    outputTokens: t.dashboard.output
  }
  return (
    <div className="flex items-center gap-4 text-xs text-muted-foreground">
      {SERIES.map((s) => (
        <span key={s.key} className="flex items-center gap-1.5">
          <span className={cn('size-2.5 rounded-sm', s.swatch)} />
          {label[s.key]}
        </span>
      ))}
    </div>
  )
}

export function UsageChart({ days }: { days: UsageDay[] }) {
  const { t, locale } = useI18n()
  const [ref, { width, height }] = useSize()
  const [hover, setHover] = useState<number | null>(null)
  const compact = new Intl.NumberFormat(locale, { notation: 'compact', maximumFractionDigits: 1 })
  const full = new Intl.NumberFormat(locale)
  const max = niceMax(Math.max(0, ...days.map(dayTotal)))
  const plot = Math.max(0, width - AXIS)
  const slot = days.length ? plot / days.length : 0
  const bar = Math.min(slot, Math.max(2, Math.min(28, slot * 0.7)))
  const inner = height - BOTTOM
  const y = (v: number) => inner - (v / max) * (inner - 8)
  const ticks = [0, max / 2, max]
  const labelEvery = Math.max(1, Math.ceil(days.length / 6))
  const shown = hover === null ? null : days[hover]
  const label: Record<Series, string> = {
    inputTokens: t.dashboard.input,
    cacheReadTokens: t.dashboard.cacheRead,
    outputTokens: t.dashboard.output
  }

  return (
    <div ref={ref} className="relative min-h-0 w-full flex-1" onMouseLeave={() => setHover(null)}>
      {width > 0 && height > BOTTOM && (
        <svg width={width} height={height} className="absolute inset-0" role="img" aria-label={t.dashboard.usage}>
          {ticks.map((tick) => (
            <g key={tick}>
              <line
                x1={AXIS}
                x2={width}
                y1={y(tick)}
                y2={y(tick)}
                className="stroke-border"
                strokeDasharray={tick === 0 ? undefined : '2 3'}
              />
              <text x={AXIS - 8} y={y(tick)} dy="0.32em" textAnchor="end" className="fill-muted-foreground text-[10px]">
                {compact.format(tick)}
              </text>
            </g>
          ))}
          {days.map((d, i) => {
            const x = AXIS + i * slot + (slot - bar) / 2
            let base = 0
            const segments = SERIES.flatMap((s) => {
              const value = d[s.key]
              if (value <= 0) return []
              const top = base + value
              const seg = { key: s.key, fill: s.fill, y0: y(base), y1: y(top) }
              base = top
              return [seg]
            })
            return (
              <g key={d.day} aria-label={t.dashboard.dayLabel(d.day, full.format(dayTotal(d)))}>
                {hover === i && (
                  <rect x={AXIS + i * slot} y={0} width={slot} height={inner} className="fill-muted/60" />
                )}
                {segments.map((seg, k) => {
                  const last = k === segments.length - 1
                  const gap = k > 0 && seg.y0 - seg.y1 > GAP + 1 ? GAP : 0
                  const h = Math.max(1, seg.y0 - seg.y1 - gap)
                  const top = seg.y0 - gap - h
                  const r = last ? Math.min(4, bar / 2, h) : 0
                  return (
                    <path
                      key={seg.key}
                      className={seg.fill}
                      d={`M${x},${top + h} V${top + r} Q${x},${top} ${x + r},${top} H${x + bar - r} Q${x + bar},${top} ${x + bar},${top + r} V${top + h} Z`}
                    />
                  )
                })}
                {i % labelEvery === 0 && (
                  <text
                    x={AXIS + i * slot + slot / 2}
                    y={height - 6}
                    textAnchor="middle"
                    className="fill-muted-foreground text-[10px]"
                  >
                    {d.day.slice(5)}
                  </text>
                )}
                <rect
                  x={AXIS + i * slot}
                  y={0}
                  width={slot}
                  height={height}
                  fill="transparent"
                  onMouseEnter={() => setHover(i)}
                />
              </g>
            )
          })}
        </svg>
      )}
      {shown && hover !== null && (
        <div
          role="tooltip"
          className="pointer-events-none absolute top-2 z-10 min-w-40 rounded-md border bg-popover px-3 py-2 text-xs shadow-md"
          style={
            AXIS + hover * slot > width / 2
              ? { right: width - (AXIS + hover * slot) + 8 }
              : { left: AXIS + (hover + 1) * slot + 8 }
          }
        >
          <div className="mb-1 font-medium">{shown.day}</div>
          {[...SERIES].reverse().map((s) => (
            <div key={s.key} className="flex items-center justify-between gap-4">
              <span className="flex items-center gap-1.5 text-muted-foreground">
                <span className={cn('size-2 rounded-sm', s.swatch)} />
                {label[s.key]}
              </span>
              <span className="tabular-nums">{full.format(shown[s.key])}</span>
            </div>
          ))}
          <div className="mt-1 flex justify-between gap-4 border-t pt-1 font-medium">
            <span>{t.dashboard.total}</span>
            <span className="tabular-nums">{full.format(dayTotal(shown))}</span>
          </div>
        </div>
      )}
    </div>
  )
}
