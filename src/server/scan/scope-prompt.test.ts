import { describe, expect, test } from 'vitest'
import type { Scope } from '@shared/scope'
import { plannerPrompt } from './planner'
import { retestPrompt, workerPrompt } from './worker'

const origin: Scope = { kind: 'origin', host: 'some.page.com', origin: 'https://some.page.com', port: 443 }
const host: Scope = { kind: 'host', host: 'some.page.com' }

describe('scope in the agent prompts', () => {
  test('an origin target puts other ports of the host out of scope', () => {
    for (const prompt of [
      plannerPrompt(origin, '', 'en'),
      workerPrompt(origin, '', 'en'),
      retestPrompt(origin, '', 'en')
    ]) {
      expect(prompt).toContain('https://some.page.com only')
      expect(prompt).toContain('some.page.com:8081')
    }
    expect(plannerPrompt(origin, '', 'en')).not.toContain('The whole host is in scope')
    expect(workerPrompt(origin, '', 'en')).not.toContain('nmap')
  })

  test('a host target keeps the whole host in scope', () => {
    expect(plannerPrompt(host, '', 'en')).toContain('The whole host is in scope')
    expect(workerPrompt(host, '', 'en')).toContain('the host some.page.com on any port')
    expect(workerPrompt(host, '', 'en')).toContain('nmap for TCP ports')
  })
})
