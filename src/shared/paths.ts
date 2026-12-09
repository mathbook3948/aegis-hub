const MAX_DECODE_ROUNDS = 3

export function normalizePath(raw: string): string | null {
  let path = raw
  for (let round = 0; round < MAX_DECODE_ROUNDS; round += 1) {
    let next: string
    try {
      next = decodeURIComponent(path)
    } catch {
      return null
    }
    if (next === path) break
    path = next
  }
  if (/%[0-9a-f]{2}/i.test(path) && path !== safeOnce(path)) return null
  const segments: string[] = []
  for (const part of path.replace(/\\/g, '/').split('/')) {
    const segment = part
      .split(';')[0]
      .replace(/[\s\p{Cc}]+$/u, '')
      .toLowerCase()
    if (segment === '' || segment === '.') continue
    if (segment === '..') segments.pop()
    else segments.push(segment)
  }
  return `/${segments.join('/')}`
}

function safeOnce(path: string): string | null {
  try {
    return decodeURIComponent(path)
  } catch {
    return null
  }
}

export function isExcludedPath(pathname: string, rules: readonly string[]): boolean {
  if (rules.length === 0) return false
  const path = normalizePath(pathname)
  if (path === null) return true
  return rules.some((rule) => {
    const normal = normalizePath(rule)
    if (normal === null || normal === '/') return false
    return path === normal || path.startsWith(`${normal}/`)
  })
}
