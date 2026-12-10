export interface LayoutEdge {
  srcId: number
  dstId: number
}

export interface Point {
  x: number
  y: number
}

export const COLUMN_WIDTH = 340
export const ROW_HEIGHT = 168

export function layoutGraph(ids: number[], edges: LayoutEdge[]): Map<number, Point> {
  const known = new Set(ids)
  const parents = new Map<number, number[]>(ids.map((id) => [id, []]))
  for (const e of edges) {
    if (known.has(e.srcId) && known.has(e.dstId) && e.srcId !== e.dstId) parents.get(e.dstId)?.push(e.srcId)
  }

  const depth = new Map<number, number>(ids.map((id) => [id, 0]))
  for (let round = 0; round < ids.length; round++) {
    let changed = false
    for (const id of ids) {
      const next = Math.max(0, ...(parents.get(id) ?? []).map((p) => (depth.get(p) ?? 0) + 1))
      if (next > (depth.get(id) ?? 0) && next < ids.length) {
        depth.set(id, next)
        changed = true
      }
    }
    if (!changed) break
  }

  const layers: number[][] = []
  for (const id of [...ids].sort((a, b) => a - b)) {
    const d = depth.get(id) ?? 0
    const layer = layers[d] ?? []
    layer.push(id)
    layers[d] = layer
  }

  const row = new Map<number, number>()
  layers.forEach((layer, d) => {
    if (d === 0 || layer.length === 0) {
      layer.forEach((id, i) => row.set(id, i - (layer.length - 1) / 2))
      return
    }
    const wanted = new Map<number, number>()
    for (const id of layer) {
      const placed = (parents.get(id) ?? []).filter((p) => row.has(p))
      const avg = placed.reduce((sum, p) => sum + (row.get(p) ?? 0), 0) / Math.max(1, placed.length)
      wanted.set(id, avg)
    }
    layer.sort((a, b) => (wanted.get(a) ?? 0) - (wanted.get(b) ?? 0) || a - b)
    const slots: number[] = []
    for (const id of layer) {
      const prev = slots.at(-1)
      const want = wanted.get(id) ?? 0
      slots.push(prev === undefined ? want : Math.max(want, prev + 1))
    }
    const drift = layer.reduce((sum, id, i) => sum + (slots[i] ?? 0) - (wanted.get(id) ?? 0), 0) / layer.length
    layer.forEach((id, i) => row.set(id, (slots[i] ?? 0) - drift))
  })

  return new Map(ids.map((id) => [id, { x: (depth.get(id) ?? 0) * COLUMN_WIDTH, y: (row.get(id) ?? 0) * ROW_HEIGHT }]))
}
