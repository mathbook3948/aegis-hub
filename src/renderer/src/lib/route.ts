export type PageId = 'dashboard' | 'targets' | 'scans' | 'findings' | 'model' | 'settings'

export type Route =
  | { page: Exclude<PageId, 'scans' | 'targets' | 'findings'> }
  | { page: 'findings'; findingId: number | null }
  | { page: 'scans'; scanId: number | null }
  | { page: 'targets'; targetId: number | null }

export type Navigate = (route: Route) => void

export function toPage(page: PageId): Route {
  if (page === 'scans') return { page, scanId: null }
  if (page === 'targets') return { page, targetId: null }
  if (page === 'findings') return { page, findingId: null }
  return { page }
}
