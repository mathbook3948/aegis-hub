import { describe, expect, test } from 'vitest'
import type { BrowseJob } from '@shared/protocol'
import { actionScript, isNoModalsWarning, judgeRequest, MAX_LINKS, toSnapshot, withoutModals } from './browse-policy'

const job: BrowseJob = {
  scope: { kind: 'origin', host: 'app.example.com', origin: 'https://app.example.com', port: 443 },
  url: 'https://app.example.com/',
  actions: [],
  cookies: [],
  maxRequests: 3,
  allowWriteMethods: false,
  proxyPort: 1,
  timeoutMs: 10_000
}

describe('judgeRequest', () => {
  test('allows and counts requests to the registered host', () => {
    expect(judgeRequest('https://app.example.com/app.js', 'GET', job, 0)).toEqual({ allow: true, counted: true })
    expect(judgeRequest('https://app.example.com/api', 'POST', job, 2)).toEqual({ allow: true, counted: true })
  })

  test('allows other ports only for a whole host target', () => {
    const hostJob: BrowseJob = { ...job, scope: { kind: 'host', host: 'app.example.com' } }
    expect(judgeRequest('http://app.example.com:8080/api', 'GET', hostJob, 0).allow).toBe(true)
  })

  test('allows local schemes without counting them', () => {
    expect(judgeRequest('data:image/png;base64,AAAA', 'GET', job, 3)).toEqual({ allow: true, counted: false })
  })

  test.each([
    ['https://cdn.example.net/x.js', 'GET', 0, /out of scope/],
    ['https://app.example.com.evil.test/', 'GET', 0, /out of scope/],
    ['https://app.example.com:8081/', 'GET', 0, /out of scope/],
    ['http://app.example.com/', 'GET', 0, /out of scope/],
    ['wss://app.example.com/socket', 'GET', 0, /wss: is not allowed/],
    ['file:///etc/passwd', 'GET', 0, /file: is not allowed/],
    ['https://user:pw@app.example.com/', 'GET', 0, /credentials/],
    ['https://app.example.com/item/1', 'DELETE', 0, /DELETE is not enabled/],
    ['https://app.example.com/more', 'GET', 3, /used up/]
  ])('blocks %s %s', (url, method, used, reason) => {
    const verdict = judgeRequest(url, method, job, used)
    expect(verdict.allow).toBe(false)
    if (!verdict.allow) expect(verdict.reason).toMatch(reason)
  })

  test('allows write methods only when the target enables them', () => {
    expect(judgeRequest('https://app.example.com/x', 'PUT', { ...job, allowWriteMethods: true }, 0).allow).toBe(true)
  })
})

describe('withoutModals', () => {
  test('sandboxes the page without allow-modals so alert and print never open a window', () => {
    const [policy] = withoutModals({ 'Content-Type': ['text/html'] })['Content-Security-Policy'] ?? []
    expect(policy).toMatch(/^sandbox /)
    expect(policy).toContain('allow-scripts')
    expect(policy).toContain('allow-same-origin')
    expect(policy).not.toContain('allow-modals')
    expect(policy).not.toContain('allow-popups')
  })

  test("keeps the page's own policy next to the sandbox", () => {
    const headers = withoutModals({ 'Content-Security-Policy': ["default-src 'self'"] })
    expect(headers['Content-Security-Policy']).toEqual(["default-src 'self'", expect.stringMatching(/^sandbox /)])
  })

  test("recognizes only Chromium's warning about the sandbox it adds", () => {
    expect(
      isNoModalsWarning(
        'An iframe which has both allow-scripts and allow-same-origin for its sandbox attribute can escape its sandboxing.'
      )
    ).toBe(true)
    expect(isNoModalsWarning("Ignored call to 'alert()'. The document is sandboxed")).toBe(false)
  })
})

describe('actionScript', () => {
  test('quotes the selector and value so they cannot break out of the script', () => {
    const script = actionScript({ type: 'fill', selector: `a'); alert(1); ('`, value: '"); x("' })
    expect(script).toContain(JSON.stringify(`a'); alert(1); ('`))
    expect(script).toContain(JSON.stringify('"); x("'))
  })
})

describe('toSnapshot', () => {
  test('keeps only the expected fields and cuts them to size', () => {
    const snapshot = toSnapshot({
      title: 'x'.repeat(10_000),
      text: 42,
      links: Array.from({ length: MAX_LINKS + 100 }, () => 'https://app.example.com/'),
      forms: [{ action: '/login', method: 'post', fields: [{ name: 'user', type: 'text', extra: 'drop' }] }],
      evil: 'ignored'
    })
    expect(snapshot.title).toHaveLength(500)
    expect(snapshot.text).toBe('')
    expect(snapshot.links).toHaveLength(MAX_LINKS)
    expect(snapshot.forms).toEqual([{ action: '/login', method: 'post', fields: [{ name: 'user', type: 'text' }] }])
    expect(snapshot).not.toHaveProperty('evil')
  })

  test('turns anything else into an empty snapshot', () => {
    expect(toSnapshot('nope')).toEqual({ title: '', finalUrl: '', text: '', links: [], forms: [] })
  })
})
