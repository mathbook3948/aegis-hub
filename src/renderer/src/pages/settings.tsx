import { Diagnostics } from '@renderer/components/diagnostics'
import { FormRow, FormSection, PageHeader, SelectField } from '@renderer/components/page'
import { LOCALE_LABELS, LOCALES, useI18n } from '@renderer/i18n'

const OPTIONS = LOCALES.map((value) => ({ value, label: LOCALE_LABELS[value] }))

export function Settings() {
  const { t, locale, setLocale } = useI18n()
  return (
    <div className="max-w-4xl">
      <PageHeader title={t.nav.settings} description={t.settings.description} />
      <div className="grid gap-6">
        <FormSection title={t.settings.general}>
          <FormRow id="app-language" label={t.settings.language} hint={t.settings.languageHint}>
            <SelectField
              id="app-language"
              label={t.settings.language}
              value={locale}
              options={OPTIONS}
              onChange={setLocale}
              className="w-full"
            />
          </FormRow>
        </FormSection>
        <Diagnostics />
      </div>
    </div>
  )
}
