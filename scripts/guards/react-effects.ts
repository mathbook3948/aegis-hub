import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { projectFiles, readList } from './lib.ts'

const ALLOWED = 'guards/react-effects.txt'
const SCOPE = /^src\/renderer\/.*\.tsx?$/
const SHARED_HOOKS = /^src\/renderer\/src\/lib\/hooks\.ts$/
const HOOKS = ['useEffect', 'useLayoutEffect', 'useInsertionEffect', 'useEffectEvent'] as const

type Hook = (typeof HOOKS)[number]

const CRITERIA: Record<string, { hooks: readonly Hook[]; path?: RegExp }> = {
  load: { hooks: ['useEffect'], path: SHARED_HOOKS },
  subscription: { hooks: ['useEffect'] },
  timer: { hooks: ['useEffect'], path: SHARED_HOOKS },
  layout: { hooks: ['useLayoutEffect'] },
  vendored: { hooks: HOOKS, path: /^src\/renderer\/src\/(components\/ui|hooks)\// }
}

const CALL = new RegExp(`\\b(${HOOKS.join('|')})\\s*\\(`, 'g')
const ALIAS = new RegExp(`\\b(${HOOKS.join('|')})\\s+as\\b`, 'g')
const DECLARATION = /^(?:export\s+)?(?:default\s+)?(?:async\s+)?(?:function\s*\*?\s*(\w+)|(?:const|let)\s+(\w+)\s*[:=])/

export interface EffectUse {
  file: string
  owner: string
  hook: Hook
  line: number
}

export interface Allowance {
  file: string
  owner: string
  hook: string
  criterion: string
  reason: string
}

const key = (u: { file: string; owner: string }) => `${u.file} ${u.owner}`

export function effectUsesIn(file: string, text: string): { uses: EffectUse[]; aliases: number[] } {
  const lines = text.split('\n')
  const uses: EffectUse[] = []
  const aliases: number[] = []
  let owner = '<module>'
  lines.forEach((line, index) => {
    const declared = DECLARATION.exec(line)
    if (declared) owner = declared[1] ?? declared[2]
    for (const m of line.matchAll(CALL)) uses.push({ file, owner, hook: m[1] as Hook, line: index + 1 })
    for (const _ of line.matchAll(ALIAS)) aliases.push(index + 1)
  })
  return { uses, aliases }
}

export function parseAllowance(line: string): Allowance | string {
  const [file = '', owner = '', hook = '', criterion = '', ...reason] = line.split(/\s+/)
  const rule = CRITERIA[criterion]
  if (!rule) return `${line}: criterion must be one of ${Object.keys(CRITERIA).join(', ')}`
  if (!rule.hooks.includes(hook as Hook)) return `${line}: ${criterion} allows only ${rule.hooks.join(', ')}`
  if (rule.path && !rule.path.test(file)) return `${line}: ${criterion} applies only to files matching ${rule.path}`
  if (reason.length === 0) return `${line}: give the reason this effect is needed`
  return { file, owner, hook, criterion, reason: reason.join(' ') }
}

export function effectViolations(uses: EffectUse[], lines: string[]): string[] {
  const violations: string[] = []
  const allowed = new Map<string, string>()
  for (const line of lines) {
    const parsed = parseAllowance(line)
    if (typeof parsed === 'string') violations.push(`${ALLOWED}: ${parsed}`)
    else if (allowed.has(key(parsed))) violations.push(`${ALLOWED}: ${key(parsed)} is listed twice`)
    else allowed.set(key(parsed), parsed.hook)
  }
  const seen = new Set<string>()
  for (const use of uses) {
    const where = `${use.file}:${use.line}`
    if (allowed.get(key(use)) !== use.hook)
      violations.push(
        `${where}: ${use.hook} in ${use.owner} is not allowed. Derive the value, act in the event handler, or add it to ${ALLOWED} if it meets a criterion`
      )
    else if (seen.has(key(use))) violations.push(`${where}: ${use.owner} may call one effect hook once`)
    seen.add(key(use))
  }
  for (const k of allowed.keys()) if (!seen.has(k)) violations.push(`${ALLOWED}: ${k} no longer exists`)
  return violations
}

export function check(root: string): string[] {
  const uses: EffectUse[] = []
  const violations: string[] = []
  for (const file of projectFiles(root).filter((f) => SCOPE.test(f))) {
    const found = effectUsesIn(file, readFileSync(join(root, file), 'utf8'))
    uses.push(...found.uses)
    for (const line of found.aliases) violations.push(`${file}:${line}: do not rename an effect hook on import`)
  }
  return [...violations, ...effectViolations(uses, readList(root, ALLOWED))]
}
