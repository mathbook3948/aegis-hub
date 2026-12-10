import type { Finding } from '@shared/api'
import { toAppMessage } from '@shared/i18n/errors'
import { server } from './server'

export const loadTargets = () => server.call('target.list')

export const isOpen = (f: Finding) => f.status === 'open' || f.status === 'in_progress'

export const isNotFound = (error: unknown): boolean =>
  error !== null && error !== undefined && toAppMessage(error).code === 'target.not_found'
