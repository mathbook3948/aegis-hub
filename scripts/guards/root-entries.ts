import { lstatSync } from 'node:fs'
import { join } from 'node:path'
import { projectFiles, readList } from './lib.ts'

const ALLOWED = 'guards/root-entries.txt'

export function strayEntries(files: string[], allowed: string[]): string[] {
  const unlisted = new Set(files.map((f) => f.split('/')[0]).filter((e) => !allowed.includes(e)))
  return [...unlisted].sort().map((e) => `${e} is not listed in ${ALLOWED}`)
}

export function check(root: string): string[] {
  const files = projectFiles(root)
  const symlinks = files.filter((f) => lstatSync(join(root, f), { throwIfNoEntry: false })?.isSymbolicLink())
  return [...strayEntries(files, readList(root, ALLOWED)), ...symlinks.map((f) => `${f} is a symbolic link`)]
}
