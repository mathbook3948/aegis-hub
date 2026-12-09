import { readFileSync } from 'node:fs'
import { builtinModules } from 'node:module'
import { dirname, join, normalize } from 'node:path'
import { projectFiles } from './lib.ts'

type Zone = 'main' | 'server' | 'preload' | 'renderer' | 'shared'
type Target = Zone | 'electron' | 'node' | 'package'

const ZONES: Zone[] = ['main', 'server', 'preload', 'renderer', 'shared']

const ALLOWED: Record<Zone, { value: Target[]; type: Target[] }> = {
  main: { value: ['main', 'shared', 'electron', 'node', 'package'], type: [] },
  server: { value: ['server', 'shared', 'node', 'package'], type: ['electron'] },
  preload: { value: ['preload', 'shared', 'electron'], type: [] },
  renderer: { value: ['renderer', 'shared', 'package'], type: ['preload'] },
  shared: { value: ['shared'], type: [] }
}

const IMPORT =
  /(?:^|\n)\s*(?:import|export)\s+(type\s+)?(?:[^'";]*?\sfrom\s+)?['"]([^'"]+)['"]|import\(\s*['"]([^'"]+)['"]\s*\)/g

export function zoneOf(path: string): Zone | null {
  const match = /^src\/([^/]+)\//.exec(path)
  return match && (ZONES as string[]).includes(match[1]) ? (match[1] as Zone) : null
}

export function targetOf(fromFile: string, specifier: string): Target {
  if (specifier === 'electron' || specifier.startsWith('electron/')) return 'electron'
  if (specifier.startsWith('node:') || builtinModules.includes(specifier)) return 'node'
  if (specifier.startsWith('@shared/')) return 'shared'
  if (specifier.startsWith('@renderer/')) return 'renderer'
  if (specifier.startsWith('.')) return zoneOf(normalize(join(dirname(fromFile), specifier)) + '/') ?? 'package'
  return 'package'
}

export function violationsIn(file: string, text: string): string[] {
  const zone = zoneOf(file)
  if (!zone) return []
  const violations: string[] = []
  for (const m of text.matchAll(IMPORT)) {
    const typeOnly = Boolean(m[1])
    const specifier = m[2] ?? m[3]
    const target = targetOf(file, specifier)
    const rule = ALLOWED[zone]
    if (rule.value.includes(target) || (typeOnly && rule.type.includes(target))) continue
    violations.push(`${file}: ${zone} must not ${typeOnly ? 'type-import' : 'import'} ${target} ('${specifier}')`)
  }
  return violations
}

export function check(root: string): string[] {
  return projectFiles(root)
    .filter((f) => /\.(ts|tsx)$/.test(f))
    .flatMap((f) => violationsIn(f, readFileSync(join(root, f), 'utf8')))
}
