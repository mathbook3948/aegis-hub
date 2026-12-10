export type PageId = 'dashboard' | 'targets' | 'findings' | 'model' | 'settings'

export type Route =
  | { page: Exclude<PageId, 'targets' | 'findings'> }
  | { page: 'findings'; findingId: number | null }
  | { page: 'targets'; targetId: number | null; nodeId?: number }

export type Navigate = (route: Route) => void

export function toPage(page: PageId): Route {
  if (page === 'targets') return { page, targetId: null }
  if (page === 'findings') return { page, findingId: null }
  return { page }
}
