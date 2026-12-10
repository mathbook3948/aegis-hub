import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import * as docs from './guards/docs.ts'
import * as forbiddenChars from './guards/forbidden-chars.ts'
import * as ipcSurface from './guards/ipc-surface.ts'
import type { Guard } from './guards/lib.ts'
import * as networkAccess from './guards/network-access.ts'
import * as processBoundaries from './guards/process-boundaries.ts'
import * as reactEffects from './guards/react-effects.ts'
import * as rootEntries from './guards/root-entries.ts'

const GUARDS: Record<string, Guard> = {
  'root-entries': rootEntries.check,
  'forbidden-chars': forbiddenChars.check,
  'process-boundaries': processBoundaries.check,
  'ipc-surface': ipcSurface.check,
  'network-access': networkAccess.check,
  'react-effects': reactEffects.check,
  docs: docs.check
}

const COMMANDS: Record<string, Guard> = { ...GUARDS, 'docs-write': docs.write }

const root = join(dirname(fileURLToPath(import.meta.url)), '..')
const names = process.argv.slice(2)
const selected = names.length ? names : Object.keys(GUARDS)

let failed = false
for (const name of selected) {
  const run = COMMANDS[name]
  if (!run) {
    console.error(`usage: guard [${Object.keys(COMMANDS).join('|')}]...`)
    process.exit(2)
  }
  for (const v of run(root)) {
    console.error(`${name}: ${v}`)
    failed = true
  }
}
process.exit(failed ? 1 : 0)
