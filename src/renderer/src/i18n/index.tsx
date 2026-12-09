import { createContext, useContext, useEffect, useMemo, useState, type ReactNode } from 'react'
import { en, type Messages } from './en'
import { ko } from './ko'
import { formatTime, initialLocale, type Locale } from './locale'

export type { Messages }
export { LOCALE_LABELS, LOCALES, type Locale } from './locale'

const MESSAGES: Record<Locale, Messages> = { en, ko }
const STORAGE_KEY = 'aegis-locale'

interface I18n {
  locale: Locale
  t: Messages
  time: (iso: string | null) => string
  clock: (at: number) => string
  setLocale: (locale: Locale) => void
}

const I18nContext = createContext<I18n | null>(null)

export function I18nProvider({ children }: { children: ReactNode }) {
  const [locale, setLocaleState] = useState(() => initialLocale(localStorage.getItem(STORAGE_KEY), navigator.language))

  useEffect(() => {
    document.documentElement.lang = locale
  }, [locale])

  const value = useMemo(() => {
    const setLocale = (next: Locale) => {
      localStorage.setItem(STORAGE_KEY, next)
      setLocaleState(next)
    }
    return {
      locale,
      t: MESSAGES[locale],
      time: (iso: string | null) => formatTime(iso, locale),
      clock: (at: number) => new Date(at).toLocaleTimeString(locale),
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
