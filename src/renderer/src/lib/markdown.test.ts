import { describe, expect, it } from 'vitest'
import { parseMarkdown } from './markdown'

describe('parseMarkdown', () => {
  it('reads the headings, lists, fences and paragraphs a scan report uses', () => {
    const source = [
      '# Report for app\\_example',
      '',
      '- Target: app.example.com',
      '- Status: done',
      '',
      '## Findings',
      '',
      '````',
      '```nested```',
      '# not a heading',
      '````',
      '',
      'First line',
      'second line'
    ].join('\n')
    expect(parseMarkdown(source)).toEqual([
      { kind: 'heading', level: 1, text: 'Report for app_example' },
      { kind: 'list', items: ['Target: app.example.com', 'Status: done'] },
      { kind: 'heading', level: 2, text: 'Findings' },
      { kind: 'code', text: '```nested```\n# not a heading' },
      { kind: 'paragraph', text: 'First line\nsecond line' }
    ])
  })
})
