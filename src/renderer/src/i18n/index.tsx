import { createContext, useContext, useMemo, useState, type ReactNode } from 'react'
import { codesEn } from '@shared/i18n/codes-en'
import { codesKo } from '@shared/i18n/codes-ko'
import { en, type Messages } from '@shared/i18n/en'
import { toAppMessage } from '@shared/i18n/errors'
import { ko } from '@shared/i18n/ko'
import { formatTime, initialLocale, type Locale } from '@shared/i18n/locale'
import { type AppMessage, type MessageCatalog, renderMessage } from '@shared/i18n/messages'

export type { Messages }
export { LOCALE_LABELS, LOCALES, type Locale } from '@shared/i18n/locale'

const MESSAGES: Record<Locale, Messages> = { en, ko }
const CODES: Record<Locale, MessageCatalog> = { en: codesEn, ko: codesKo }
const STORAGE_KEY = 'aegis-locale'

interface I18n {
  locale: Locale
  t: Messages
  time: (iso: string | null) => string
  clock: (at: number) => string
  say: (m: AppMessage) => string
  sayError: (error: unknown) => string
  setLocale: (locale: Locale) => void
}

const I18nContext = createContext<I18n | null>(null)

export function startLocale(): Locale {
  const locale = initialLocale(localStorage.getItem(STORAGE_KEY), navigator.language)
  document.documentElement.lang = locale
  return locale
}

export function I18nProvider({ initial, children }: { initial: Locale; children: ReactNode }) {
  const [locale, setLocaleState] = useState(initial)

  const value = useMemo(() => {
    const setLocale = (next: Locale) => {
      localStorage.setItem(STORAGE_KEY, next)
      document.documentElement.lang = next
      setLocaleState(next)
    }
    return {
      locale,
      t: MESSAGES[locale],
      time: (iso: string | null) => formatTime(iso, locale),
      clock: (at: number) => new Date(at).toLocaleTimeString(locale),
      say: (m: AppMessage) => renderMessage(CODES[locale], m),
      sayError: (error: unknown) => renderMessage(CODES[locale], toAppMessage(error)),
      setLocale
    }
  }, [locale])
  return <I18nContext value={value}>{children}</I18nContext>
}

export function useI18n(): I18n {
  const value = useContext(I18nContext)
  if (!value) throw new Error('useI18n needs an I18nProvider')
  return value
}
