import { describe, expect, it } from 'vitest'
import { COLUMN_WIDTH, layoutGraph, ROW_HEIGHT } from './graph-layout'

describe('layoutGraph', () => {
  it('puts each node one column right of its deepest parent', () => {
    const at = layoutGraph(
      [1, 2, 3, 4],
      [
        { srcId: 1, dstId: 2 },
        { srcId: 2, dstId: 3 },
        { srcId: 1, dstId: 4 },
        { srcId: 3, dstId: 4 }
      ]
    )
    expect([1, 2, 3, 4].map((id) => (at.get(id)?.x ?? -1) / COLUMN_WIDTH)).toEqual([0, 1, 2, 3])
  })

  it('keeps nodes in a column at least one row apart and near their parents', () => {
    const at = layoutGraph(
      [1, 2, 3, 4, 5, 6],
      [
        { srcId: 1, dstId: 2 },
        { srcId: 1, dstId: 3 },
        { srcId: 2, dstId: 4 },
        { srcId: 3, dstId: 5 },
        { srcId: 3, dstId: 6 }
      ]
    )
    const ys = [4, 5, 6].map((id) => at.get(id)?.y ?? 0)
    expect(ys[1] - ys[0]).toBeGreaterThanOrEqual(ROW_HEIGHT)
    expect(ys[2] - ys[1]).toBeGreaterThanOrEqual(ROW_HEIGHT)
    expect(at.get(4)?.y).toBeLessThan(at.get(5)?.y ?? 0)
  })

  it('survives cycles and edges to unknown nodes', () => {
    const at = layoutGraph(
      [1, 2],
      [
        { srcId: 1, dstId: 2 },
        { srcId: 2, dstId: 1 },
        { srcId: 2, dstId: 9 }
      ]
    )
    expect(at.size).toBe(2)
    for (const p of at.values()) expect(Number.isFinite(p.x) && Number.isFinite(p.y)).toBe(true)
  })
})
