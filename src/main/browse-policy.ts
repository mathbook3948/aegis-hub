import { isExcludedPath } from '@shared/paths'
import type { BrowseAction, BrowseForm, BrowseJob } from '@shared/protocol'

const LOCAL_SCHEMES = new Set(['data:', 'blob:', 'about:'])
const WEB_SCHEMES = new Set(['http:', 'https:'])
const READ_METHODS = new Set(['GET', 'HEAD', 'OPTIONS', 'POST'])

export type RequestVerdict = { allow: true; counted: boolean } | { allow: false; reason: string }

export function judgeRequest(rawUrl: string, method: string, job: BrowseJob, used: number): RequestVerdict {
  let url: URL
  try {
    url = new URL(rawUrl)
  } catch {
    return { allow: false, reason: 'invalid url' }
  }
  if (LOCAL_SCHEMES.has(url.protocol)) return { allow: true, counted: false }
  if (!WEB_SCHEMES.has(url.protocol)) return { allow: false, reason: `${url.protocol} is not allowed` }
  if (url.username || url.password) return { allow: false, reason: 'credentials in the url' }
  if (url.hostname !== job.host) return { allow: false, reason: `other host ${url.hostname}` }
  const verb = method.toUpperCase()
  if (!READ_METHODS.has(verb) && !job.allowWriteMethods) return { allow: false, reason: `${verb} is not enabled` }
  if (isExcludedPath(url.pathname, job.excludedPaths)) return { allow: false, reason: `${url.pathname} is excluded` }
  if (used >= job.maxRequests) return { allow: false, reason: 'request budget for this page is used up' }
  return { allow: true, counted: true }
}

export function actionScript(action: BrowseAction): string {
  const selector = JSON.stringify(action.selector)
  if (action.type === 'click') {
    return `(() => { const el = document.querySelector(${selector}); if (!el) return 'no element matches ' + ${selector}; el.click(); return null })()`
  }
  const value = JSON.stringify(action.value)
  return `(() => { const el = document.querySelector(${selector}); if (!el) return 'no element matches ' + ${selector}; el.focus(); el.value = ${value}; el.dispatchEvent(new Event('input', { bubbles: true })); el.dispatchEvent(new Event('change', { bubbles: true })); return null })()`
}

export const SNAPSHOT_SCRIPT = `(() => {
  const cut = (v, n) => String(v || '').slice(0, n)
  const text = cut(document.body ? document.body.innerText : '', 6000)
  const links = [...new Set([...document.querySelectorAll('a[href]')].slice(0, 500).map((a) => cut(a.href, 2000)))].slice(0, 60)
  const forms = [...document.forms].slice(0, 20).map((f) => ({
    action: cut(f.action, 2000),
    method: cut(f.getAttribute('method') || 'get', 20).toLowerCase(),
    fields: [...f.elements].filter((e) => e.name).slice(0, 30).map((e) => ({ name: cut(e.name, 500), type: cut(e.type || e.tagName.toLowerCase(), 40) }))
  }))
  return { title: cut(document.title, 500), finalUrl: cut(location.href, 2000), text, links, forms }
})()`

export function clip(text: string, max = 300): string {
  return text.length > max ? `${text.slice(0, max)}...` : text
}

export interface Snapshot {
  title: string
  finalUrl: string
  text: string
  links: string[]
  forms: BrowseForm[]
}

const TEXT_CHARS = 6000
const SHORT_CHARS = 500
const MAX_LINKS = 60
const MAX_FORMS = 20
const MAX_FIELDS = 30

export function toSnapshot(raw: unknown): Snapshot {
  const value = typeof raw === 'object' && raw !== null ? (raw as Record<string, unknown>) : {}
  const str = (v: unknown, max: number) => (typeof v === 'string' ? v.slice(0, max) : '')
  const list = (v: unknown, max: number) => (Array.isArray(v) ? v.slice(0, max) : [])
  return {
    title: str(value.title, SHORT_CHARS),
    finalUrl: str(value.finalUrl, SHORT_CHARS * 4),
    text: str(value.text, TEXT_CHARS),
    links: list(value.links, MAX_LINKS).map((l) => str(l, SHORT_CHARS * 4)),
    forms: list(value.forms, MAX_FORMS).map((f) => {
      const form = typeof f === 'object' && f !== null ? (f as Record<string, unknown>) : {}
      return {
        action: str(form.action, SHORT_CHARS * 4),
        method: str(form.method, 20),
        fields: list(form.fields, MAX_FIELDS).map((field) => {
          const entry = typeof field === 'object' && field !== null ? (field as Record<string, unknown>) : {}
          return { name: str(entry.name, SHORT_CHARS), type: str(entry.type, 40) }
        })
      }
    })
  }
}
