import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { projectFiles } from './lib.ts'

const TOOLS_DIR = 'src/server/tools/'
const NETWORK_MODULES = new Set([
  'http',
  'https',
  'http2',
  'net',
  'tls',
  'dgram',
  'dns',
  'undici',
  'playwright',
  'playwright-core',
  '@playwright/test'
])
const IMPORT =
  /(?:^|\n)\s*(?:import|export)\s+(?:type\s+)?(?:[^'";]*?\sfrom\s+)?['"]([^'"]+)['"]|import\(\s*['"]([^'"]+)['"]\s*\)/g
const FETCH_CALL = /(?<![\w.$])fetch\s*\(/

export function networkAccessIn(file: string, text: string): string[] {
  if (!file.startsWith('src/') || file.startsWith(TOOLS_DIR) || /\.test\.tsx?$/.test(file)) return []
  const violations: string[] = []
  for (const m of text.matchAll(IMPORT)) {
    if (/\bimport\s+type\b/.test(m[0])) continue
    const specifier = m[1] ?? m[2]
    const name = specifier.replace(/^node:/, '').split('/')[0]
    const scoped = specifier.startsWith('@') ? specifier.split('/').slice(0, 2).join('/') : name
    if (NETWORK_MODULES.has(scoped))
      violations.push(`${file}: network module '${specifier}' is only allowed in ${TOOLS_DIR}`)
  }
  if (FETCH_CALL.test(text)) violations.push(`${file}: fetch() is only allowed in ${TOOLS_DIR}`)
  return violations
}

export function check(root: string): string[] {
  return projectFiles(root)
    .filter((f) => /\.(ts|tsx)$/.test(f))
    .flatMap((f) => networkAccessIn(f, readFileSync(join(root, f), 'utf8')))
}
