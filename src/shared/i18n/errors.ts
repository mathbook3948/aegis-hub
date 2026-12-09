import { codesEn } from './codes-en'
import { type AppMessage, isAppMessage, message, renderMessage } from './messages'

export class AppError extends Error {
  readonly detail: AppMessage

  constructor(detail: AppMessage) {
    super(renderMessage(codesEn, detail))
    this.detail = detail
  }
}

export function toAppMessage(error: unknown): AppMessage {
  if (error instanceof AppError) return error.detail
  if (isAppMessage(error)) return error
  return message('error.internal', { detail: error instanceof Error ? error.message : String(error) })
}

export const englishText = (m: AppMessage): string => renderMessage(codesEn, m)
