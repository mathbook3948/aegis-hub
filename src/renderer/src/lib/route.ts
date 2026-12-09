export type PageId = 'dashboard' | 'targets' | 'scans' | 'findings' | 'model' | 'server' | 'settings'

export type Route = { page: Exclude<PageId, 'scans'> } | { page: 'scans'; scanId: number | null }

export type Navigate = (route: Route) => void

export const toPage = (page: PageId): Route => (page === 'scans' ? { page, scanId: null } : { page })
