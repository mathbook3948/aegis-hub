import { describe, expect, it } from 'vitest'
import { formatTime, initialLocale } from './locale'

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
