export const LOCALES = ['en', 'ko'] as const
export type Locale = (typeof LOCALES)[number]

export const LOCALE_LABELS: Record<Locale, string> = { en: 'English', ko: '한국어' }

export const isLocale = (raw: unknown): raw is Locale =>
  typeof raw === 'string' && (LOCALES as readonly string[]).includes(raw)

export function initialLocale(stored: string | null, system: string): Locale {
  if (isLocale(stored)) return stored
  return system.toLowerCase().startsWith('ko') ? 'ko' : 'en'
}

export function formatTime(iso: string | null, locale: Locale): string {
  if (!iso) return '-'
  return new Date(iso).toLocaleString(locale, { month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' })
}
