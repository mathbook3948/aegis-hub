export type Scope = { kind: 'origin'; host: string; origin: string; port: number } | { kind: 'host'; host: string }

export function inScope(url: URL, scope: Scope): boolean {
  if (url.protocol !== 'http:' && url.protocol !== 'https:') return false
  return scope.kind === 'origin' ? url.origin === scope.origin : url.hostname === scope.host
}

export function portInScope(scope: Scope, port: number): boolean {
  return scope.kind === 'host' || port === scope.port
}

export function scopeLabel(scope: Scope): string {
  return scope.kind === 'origin' ? scope.origin : scope.host
}
