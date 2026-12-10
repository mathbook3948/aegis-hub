import { MAX_PAGE_SIZE, PAGE_SIZE, type Page, type PageParams } from '@shared/api'
import { AppError } from '@shared/i18n/errors'
import { message } from '@shared/i18n/messages'

export function pageLimit(params: PageParams): number {
  const limit = params.limit ?? PAGE_SIZE
  if (!Number.isInteger(limit) || limit < 1) return PAGE_SIZE
  return Math.min(limit, MAX_PAGE_SIZE)
}

export function encodeCursor(values: (string | number)[]): string {
  return Buffer.from(JSON.stringify(values), 'utf8').toString('base64url')
}

export function decodeCursor(
  cursor: string | null | undefined,
  shape: ('string' | 'number')[]
): (string | number)[] | null {
  if (cursor === null || cursor === undefined || cursor === '') return null
  let values: unknown
  try {
    values = JSON.parse(Buffer.from(cursor, 'base64url').toString('utf8'))
  } catch {
    throw new AppError(message('page.bad_cursor'))
  }
  if (
    !Array.isArray(values) ||
    values.length !== shape.length ||
    values.some((value, i) => typeof value !== shape[i])
  ) {
    throw new AppError(message('page.bad_cursor'))
  }
  return values as (string | number)[]
}

export function toPage<R, T>(
  rows: R[],
  limit: number,
  map: (row: R) => T,
  key: (row: R) => (string | number)[]
): Page<T> {
  const more = rows.length > limit
  const shown = more ? rows.slice(0, limit) : rows
  const last = shown.at(-1)
  return { items: shown.map(map), next: more && last !== undefined ? encodeCursor(key(last)) : null }
}
