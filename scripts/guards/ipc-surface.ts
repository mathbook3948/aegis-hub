import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { projectFiles, readList } from './lib.ts'

const ALLOWED_CHANNELS = 'guards/ipc-channels.txt'
const CHANNEL_FILE = 'src/shared/ipc.ts'
const BRIDGE = 'bridge'

const LITERAL_CHANNEL = /\bipc(?:Main|Renderer)\.\w+\(\s*['"`]/g
const EXPOSE = /exposeInMainWorld\(\s*['"]([^'"]+)['"]/g

export function channelsIn(text: string): string[] {
  return [...text.matchAll(/:\s*'([^']+)'/g)].map((m) => m[1])
}

export function check(root: string): string[] {
  const violations: string[] = []
  const allowed = readList(root, ALLOWED_CHANNELS)
  const declared = channelsIn(readFileSync(join(root, CHANNEL_FILE), 'utf8'))
  for (const c of declared)
    if (!allowed.includes(c)) violations.push(`${CHANNEL_FILE}: ${c} is not listed in ${ALLOWED_CHANNELS}`)
  for (const c of allowed)
    if (!declared.includes(c)) violations.push(`${ALLOWED_CHANNELS}: ${c} is not declared in ${CHANNEL_FILE}`)

  const exposed: string[] = []
  for (const f of projectFiles(root).filter((p) => /^src\/.*\.tsx?$/.test(p))) {
    const text = readFileSync(join(root, f), 'utf8')
    for (const _ of text.matchAll(LITERAL_CHANNEL)) violations.push(`${f}: use IpcChannel instead of a string channel`)
    for (const m of text.matchAll(EXPOSE)) {
      if (!f.startsWith('src/preload/')) violations.push(`${f}: exposeInMainWorld outside src/preload`)
      exposed.push(m[1])
    }
  }
  if (exposed.join() !== BRIDGE)
    violations.push(`preload must expose exactly window.${BRIDGE}, found [${exposed.join(', ')}]`)
  return violations
}
