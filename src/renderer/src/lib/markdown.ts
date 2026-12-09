export type Block =
  | { kind: 'heading'; level: number; text: string }
  | { kind: 'list'; items: string[] }
  | { kind: 'code'; text: string }
  | { kind: 'paragraph'; text: string }

export function parseMarkdown(source: string): Block[] {
  const blocks: Block[] = []
  const lines = source.split('\n')
  let i = 0
  while (i < lines.length) {
    const line = lines[i] ?? ''
    const fence = /^(`{3,})/.exec(line)
    if (fence) {
      const close = fence[1] ?? '```'
      const body: string[] = []
      i += 1
      while (i < lines.length && !(lines[i] ?? '').startsWith(close)) {
        body.push(lines[i] ?? '')
        i += 1
      }
      blocks.push({ kind: 'code', text: body.join('\n') })
      i += 1
      continue
    }
    const heading = /^(#{1,6})\s+([^\n]*)$/.exec(line)
    if (heading) {
      blocks.push({ kind: 'heading', level: (heading[1] ?? '#').length, text: unescapeMarkdown(heading[2] ?? '') })
      i += 1
      continue
    }
    if (/^[-*]\s+/.test(line)) {
      const items: string[] = []
      while (i < lines.length && /^[-*]\s+/.test(lines[i] ?? '')) {
        items.push(unescapeMarkdown((lines[i] ?? '').replace(/^[-*]\s+/, '')))
        i += 1
      }
      blocks.push({ kind: 'list', items })
      continue
    }
    if (line.trim() === '') {
      i += 1
      continue
    }
    const text: string[] = []
    while (i < lines.length && (lines[i] ?? '').trim() !== '' && !/^(#{1,6}\s|[-*]\s|`{3})/.test(lines[i] ?? '')) {
      text.push(lines[i] ?? '')
      i += 1
    }
    if (text.length === 0) {
      text.push(line)
      i += 1
    }
    blocks.push({ kind: 'paragraph', text: unescapeMarkdown(text.join('\n')) })
  }
  return blocks
}

const unescapeMarkdown = (text: string) => text.replace(/\\([\\`*_[\]<>#|!])/g, '$1')
