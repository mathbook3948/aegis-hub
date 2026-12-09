import { describe, expect, test } from 'vitest'
import { isExcludedPath, normalizePath } from '@shared/paths'

describe('normalizePath', () => {
  test('decodes, folds case and resolves dot segments the way servers do', () => {
    expect(normalizePath('/A//b/./c/../D;x=1/')).toBe('/a/b/d')
    expect(normalizePath('/caf%C3%A9')).toBe('/café')
    expect(normalizePath('\\admin\\delete')).toBe('/admin/delete')
    expect(normalizePath('/../../etc')).toBe('/etc')
  })

  test('gives up on paths it cannot decode', () => {
    expect(normalizePath('/%ff')).toBeNull()
  })
})

describe('isExcludedPath', () => {
  test('matches a rule and everything under it but not a longer name', () => {
    expect(isExcludedPath('/logout', ['/logout'])).toBe(true)
    expect(isExcludedPath('/logout/all', ['/logout/'])).toBe(true)
    expect(isExcludedPath('/logouts', ['/logout'])).toBe(false)
    expect(isExcludedPath('/caf%C3%A9/menu', ['/Café'])).toBe(true)
  })

  test('fails closed on undecodable paths only when rules exist', () => {
    expect(isExcludedPath('/%ff', ['/logout'])).toBe(true)
    expect(isExcludedPath('/%ff', [])).toBe(false)
  })
})
