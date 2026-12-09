export type PageId = 'dashboard' | 'targets' | 'scans' | 'findings' | 'model' | 'settings'

export type Route =
  | { page: Exclude<PageId, 'scans' | 'targets'> }
  | { page: 'scans'; scanId: number | null }
  | { page: 'targets'; targetId: number | null }

export type Navigate = (route: Route) => void

export function toPage(page: PageId): Route {
  if (page === 'scans') return { page, scanId: null }
  if (page === 'targets') return { page, targetId: null }
  return { page }
}
