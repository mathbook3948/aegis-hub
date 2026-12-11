import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import { Markdown } from './markdown'

const html = (text: string, streaming = false) => renderToStaticMarkup(createElement(Markdown, { text, streaming }))

describe('Markdown', () => {
  it('renders bold text and numbered lists', () => {
    const out = html('1. **#620 (high)** check\n2. next')
    expect(out).toContain('<ol')
    expect(out).toContain('<strong class="font-semibold">#620 (high)</strong>')
  })

  it('shows raw HTML from the model as text', () => {
    const out = html('payload <script>alert(1)</script> and <img src=x onerror=alert(1)>')
    expect(out).not.toContain('<script')
    expect(out).not.toContain('<img')
    expect(out).toContain('&lt;script&gt;alert(1)&lt;/script&gt;')
  })

  it('links only http and https addresses', () => {
    expect(html('[a](https://example.com/x)')).toContain('href="https://example.com/x"')
    expect(html('[a](javascript:alert(1))')).not.toContain('href')
    expect(html('[a](file:///etc/passwd)')).not.toContain('href')
    expect(html('[a](/relative)')).not.toContain('href')
  })

  it('never loads images', () => {
    const out = html('![tracker](https://example.com/t.png)')
    expect(out).not.toContain('<img')
    expect(out).toContain('tracker')
  })

  it('renders GFM tables and code blocks', () => {
    expect(html('| a | b |\n| - | - |\n| 1 | 2 |')).toContain('<table')
    expect(html('```http\nGET / HTTP/1.1\n```')).toContain('<pre')
  })

  it('keeps single line breaks and task list styling', () => {
    expect(html('line one\nline two')).toContain('<br/>')
    expect(html('- [ ] todo')).toMatch(/class="list-disc[^"]*contains-task-list"/)
  })

  it('closes unfinished emphasis while streaming', () => {
    expect(html('**#620 (hi', true)).toContain('<strong')
  })
})
