import { describe, expect, test } from 'vitest'
import type { Scope } from '@shared/scope'
import { plannerPrompt } from './planner'
import { retestPrompt, workerPrompt } from './worker'

const origin: Scope = { kind: 'origin', host: 'some.page.com', origin: 'https://some.page.com', port: 443 }
const host: Scope = { kind: 'host', host: 'some.page.com' }

describe('scope in the agent prompts', () => {
  test('an origin target puts other ports of the host out of scope', () => {
    for (const prompt of [
      plannerPrompt(origin, false, '', 'en'),
      workerPrompt(origin, false, '', 'en'),
      retestPrompt(origin, false, '', 'en')
    ]) {
      expect(prompt).toContain('https://some.page.com only')
      expect(prompt).toContain('some.page.com:8081')
    }
    expect(plannerPrompt(origin, false, '', 'en')).not.toContain('The whole host is in scope')
    expect(workerPrompt(origin, false, '', 'en')).not.toContain('nmap')
  })

  test('a host target keeps the whole host in scope', () => {
    expect(plannerPrompt(host, false, '', 'en')).toContain('The whole host is in scope')
    expect(workerPrompt(host, false, '', 'en')).toContain('the host some.page.com on any port')
    expect(workerPrompt(host, false, '', 'en')).toContain('nmap for TCP ports')
  })

  test('write methods reach the prompts only when the target enables them', () => {
    for (const prompt of [
      plannerPrompt(host, true, '', 'en'),
      workerPrompt(host, true, '', 'en'),
      retestPrompt(host, true, '', 'en')
    ]) {
      expect(prompt).toContain('The owner enabled write methods for this target')
    }
    expect(workerPrompt(host, true, '', 'en')).not.toContain('Stay read-mostly')
    expect(workerPrompt(host, false, '', 'en')).toContain('Stay read-mostly')
    expect(plannerPrompt(host, false, '', 'en')).not.toContain('write-dependent directions')
    expect(plannerPrompt(host, true, '', 'en')).toContain('write-dependent directions')
  })
})
