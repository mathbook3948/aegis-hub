import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import App from './App'
import { I18nProvider, startLocale } from './i18n'
import './assets/main.css'

document.documentElement.dataset.platform = window.bridge.platform
const locale = startLocale()

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <I18nProvider initial={locale}>
      <App />
    </I18nProvider>
  </StrictMode>
)
