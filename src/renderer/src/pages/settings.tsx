import { PageHeader, Panel, SelectField } from '@renderer/components/page'
import { LOCALE_LABELS, LOCALES, useI18n } from '@renderer/i18n'

const OPTIONS = LOCALES.map((value) => ({ value, label: LOCALE_LABELS[value] }))

export function Settings() {
  const { t, locale, setLocale } = useI18n()
  return (
    <div className="max-w-3xl">
      <PageHeader title={t.nav.settings} description={t.settings.description} />
      <Panel title={t.settings.language}>
        <div className="p-4">
          <SelectField
            label={t.settings.language}
            value={locale}
            options={OPTIONS}
            onChange={setLocale}
            className="w-48"
          />
          <p className="mt-2 text-xs text-muted-foreground">{t.settings.languageHint}</p>
        </div>
      </Panel>
    </div>
  )
}
