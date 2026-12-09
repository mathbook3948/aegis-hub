import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { projectFiles } from './lib.ts'

const SKIPPED = ['.claude/skills/', 'package-lock.json']
const TEXT = /\.(ts|tsx|js|mjs|json|md|css|html|toml|yml|yaml|txt)$|(^|\/)\.[^/]+$/

const FORBIDDEN: [string, string][] = [
  ['\u2013', 'en dash'],
  ['\u2014', 'em dash'],
  ['\u00B7', 'middle dot'],
  ['\u318D', 'hangul middle dot'],
  ['\u30FB', 'katakana middle dot'],
  ['\u3008', 'left angle bracket'],
  ['\u3009', 'right angle bracket'],
  ['\u300A', 'left double angle bracket'],
  ['\u300B', 'right double angle bracket'],
  ['\u300C', 'left corner bracket'],
  ['\u300D', 'right corner bracket'],
  ['\u300E', 'left white corner bracket'],
  ['\u300F', 'right white corner bracket'],
  [' \u2022 ', 'spaced bullet']
]

export function forbiddenCharsIn(text: string): { line: number; name: string }[] {
  return text
    .split('\n')
    .flatMap((line, i) => FORBIDDEN.filter(([c]) => line.includes(c)).map(([, name]) => ({ line: i + 1, name })))
}

export function check(root: string): string[] {
  return projectFiles(root)
    .filter((f) => TEXT.test(f) && !SKIPPED.some((s) => f.startsWith(s)))
    .flatMap((f) => forbiddenCharsIn(readFileSync(join(root, f), 'utf8')).map((v) => `${f}:${v.line}: ${v.name}`))
}
