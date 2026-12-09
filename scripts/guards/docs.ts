import { existsSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

const DOCS_DIR = 'docs'
const INDEX = 'docs/README.md'
const SECTIONS = ['## 배경', '## 내용', '## 미정']
const DECISIONS = '## 내용'
const SENTENCE_ENDINGS = ['다', '요', '죠', '까']
const REASON_WORDS = ['때문', '위해', '므로', '라서']
const NAME = /^[a-z-]+$/

interface Doc {
  domain: string
  path: string
  title: string
  summary: string
}

type Parsed = { ok: true; doc: Doc } | { ok: false; problems: string[] }

function prose(line: string): string {
  return line.replace(/`[^`]*`/g, '').replace(/\]\([^)]*\)/g, ']')
}

function hasSecondSentence(text: string): boolean {
  const chars = [...text]
  return chars.some((c, i) => {
    const endsSentence = c === '.' ? i > 0 && SENTENCE_ENDINGS.includes(chars[i - 1]) : c === '?' || c === '!'
    return endsSentence && chars[i + 1] === ' ' && chars.slice(i + 2).some((n) => n.trim() !== '')
  })
}

function decisionProblems(lines: string[]): string[] {
  const problems: string[] = []
  let inDecisions = false
  lines.forEach((line, index) => {
    if (line.startsWith('## ')) {
      inDecisions = line === DECISIONS
      return
    }
    if (!inDecisions) return
    const text = prose(line)
    if (hasSecondSentence(text)) problems.push(`line ${index + 1}: a decision line holds one decision in one sentence`)
    if (REASON_WORDS.some((w) => text.includes(w)))
      problems.push(`line ${index + 1}: a decision line leaves its reasoning to the commit message`)
  })
  return problems
}

export function parseDoc(path: string, text: string): Parsed {
  const problems: string[] = []
  const parts = path.split('/')
  const [domain = '', file = ''] = parts
  const pathOk = parts.length === 2 && NAME.test(domain) && file.endsWith('.md') && NAME.test(file.slice(0, -3))
  if (!pathOk) problems.push('path must be <domain>/<title>.md in lowercase letters and hyphens')

  const lines = text.split('\n')
  const title = lines[0]?.startsWith('# ') ? lines[0].slice(2) : ''
  if (!title) problems.push('first line must be `# <title>`')

  const summary = lines[1] === '' && lines[2] && !/^[#-]/.test(lines[2]) ? lines[2] : ''
  if (!summary) problems.push('a one-line summary must follow the title after a blank line')

  const headings = lines.filter((l) => l.startsWith('## '))
  if (headings.join('\n') !== SECTIONS.join('\n')) problems.push(`sections must be exactly ${SECTIONS.join(', ')}`)

  problems.push(...decisionProblems(lines))
  return problems.length ? { ok: false, problems } : { ok: true, doc: { domain, path, title, summary } }
}

export function renderIndex(docs: Doc[]): string {
  const byDomain = new Map<string, Doc[]>()
  for (const doc of [...docs].sort((a, b) => a.path.localeCompare(b.path))) {
    byDomain.set(doc.domain, [...(byDomain.get(doc.domain) ?? []), doc])
  }
  let index = '# 문서\n\n이 목록은 `mise run docs`로 만든다. 직접 고치지 않는다. 문서 규칙은 `docs/CLAUDE.md`에 있다.\n'
  for (const domain of [...byDomain.keys()].sort()) {
    index += `\n## ${domain}\n\n`
    for (const doc of byDomain.get(domain)!) index += `- [${doc.title}](${doc.path}): ${doc.summary}\n`
  }
  return index
}

function collect(root: string): { docs: Doc[]; violations: string[] } {
  const docs: Doc[] = []
  const violations: string[] = []
  const dir = join(root, DOCS_DIR)
  for (const entry of readdirSync(dir).sort()) {
    if (!statSync(join(dir, entry)).isDirectory()) continue
    for (const file of readdirSync(join(dir, entry)).sort()) {
      const path = `${entry}/${file}`
      const parsed = parseDoc(path, readFileSync(join(dir, path), 'utf8'))
      if (parsed.ok) docs.push(parsed.doc)
      else violations.push(...parsed.problems.map((p) => `docs/${path}: ${p}`))
    }
  }
  return { docs, violations }
}

export function check(root: string): string[] {
  const { docs, violations } = collect(root)
  if (violations.length) return violations
  const index = join(root, INDEX)
  const current = existsSync(index) ? readFileSync(index, 'utf8') : ''
  return current === renderIndex(docs) ? [] : [`${INDEX} is stale. Run \`mise run docs\`.`]
}

export function write(root: string): string[] {
  const { docs, violations } = collect(root)
  if (!violations.length) writeFileSync(join(root, INDEX), renderIndex(docs))
  return violations
}
