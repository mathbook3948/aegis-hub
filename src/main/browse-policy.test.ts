import { describe, expect, test } from 'vitest'
import type { BrowseJob } from '@shared/protocol'
import { actionScript, judgeRequest, toSnapshot } from './browse-policy'

const job: BrowseJob = {
  host: 'app.example.com',
  url: 'https://app.example.com/',
  actions: [],
  maxRequests: 3,
  allowWriteMethods: false,
  excludedPaths: [],
  proxyPort: 1,
  timeoutMs: 10_000
}

describe('judgeRequest', () => {
  test('allows and counts requests to the registered host', () => {
    expect(judgeRequest('https://app.example.com/app.js', 'GET', job, 0)).toEqual({ allow: true, counted: true })
    expect(judgeRequest('http://app.example.com:8080/api', 'POST', job, 2)).toEqual({ allow: true, counted: true })
  })

  test('allows local schemes without counting them', () => {
    expect(judgeRequest('data:image/png;base64,AAAA', 'GET', job, 3)).toEqual({ allow: true, counted: false })
  })

  test.each([
    ['https://cdn.example.net/x.js', 'GET', 0, /other host/],
    ['https://app.example.com.evil.test/', 'GET', 0, /other host/],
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

  test('blocks page requests and redirects to excluded paths', () => {
    const fenced = { ...job, excludedPaths: ['/logout'] }
    expect(judgeRequest('https://app.example.com/logout?next=/', 'GET', fenced, 0).allow).toBe(false)
    expect(judgeRequest('https://app.example.com/Logout;jsessionid=1', 'POST', fenced, 0).allow).toBe(false)
    expect(judgeRequest('https://app.example.com/login', 'GET', fenced, 0).allow).toBe(true)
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
      links: Array.from({ length: 500 }, () => 'https://app.example.com/'),
      forms: [{ action: '/login', method: 'post', fields: [{ name: 'user', type: 'text', extra: 'drop' }] }],
      evil: 'ignored'
    })
    expect(snapshot.title).toHaveLength(500)
    expect(snapshot.text).toBe('')
    expect(snapshot.links).toHaveLength(60)
    expect(snapshot.forms).toEqual([{ action: '/login', method: 'post', fields: [{ name: 'user', type: 'text' }] }])
    expect(snapshot).not.toHaveProperty('evil')
  })

  test('turns anything else into an empty snapshot', () => {
    expect(toSnapshot('nope')).toEqual({ title: '', finalUrl: '', text: '', links: [], forms: [] })
  })
})
