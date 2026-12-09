import { describe, expect, it } from 'vitest'
import { codesEn } from '@shared/i18n/codes-en'
import { codesKo } from '@shared/i18n/codes-ko'
import { AppError, toAppMessage } from '@shared/i18n/errors'
import { message, renderMessage } from '@shared/i18n/messages'
import { formatTime, initialLocale } from '@shared/i18n/locale'

describe('initialLocale', () => {
  it('keeps a language the user picked before', () => {
    expect(initialLocale('en', 'ko-KR')).toBe('en')
    expect(initialLocale('ko', 'en-US')).toBe('ko')
  })

  it('follows a Korean system language on first launch', () => {
    expect(initialLocale(null, 'ko-KR')).toBe('ko')
    expect(initialLocale(null, 'ko')).toBe('ko')
  })

  it('falls back to English for other or unknown values', () => {
    expect(initialLocale(null, 'ja-JP')).toBe('en')
    expect(initialLocale('fr', 'de-DE')).toBe('en')
  })
})

describe('formatTime', () => {
  it('shows a dash when there is no time', () => {
    expect(formatTime(null, 'ko')).toBe('-')
  })
})

describe('message codes', () => {
  it('render nested messages in each language', () => {
    const reason = message('scan.nothing_finished', { reason: message('scan.budget_used') })
    expect(renderMessage(codesEn, reason)).toBe('No check finished: The request budget is used up.')
    expect(renderMessage(codesKo, reason)).toBe('끝난 점검이 없습니다: 요청 한도를 다 썼습니다.')
  })

  it('turn any thrown value into a message', () => {
    expect(toAppMessage(new AppError(message('target.empty')))).toEqual({ code: 'target.empty', params: {} })
    expect(toAppMessage(new Error('boom'))).toEqual({ code: 'error.internal', params: { detail: 'boom' } })
  })
})
