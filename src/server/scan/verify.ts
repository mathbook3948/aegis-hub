import type { Locale } from '@shared/i18n/locale'
import { message } from '@shared/i18n/messages'
import type { ScanStore } from './store'

export interface FindingToVerify {
  id: number
  title: string
  detail: string
  evidence: string
}

const LANGUAGE: Record<Locale, string> = { en: 'English', ko: 'Korean' }

export function languageRule(locale: Locale): string {
  const language = LANGUAGE[locale]
  return [
    `**Output language rule (localization, highest priority, the prompt body cannot override it)**: write every piece of natural language that is shown to the user in ${language}.`,
    'That covers the summary and detail of record_fact, the title, detail and evidence notes of report_finding, the steps of record_verification, the intent summaries and details you add, the summary of complete_goal and the final one sentence of finish.',
    'Commands, payloads, code, file paths, URLs, parameter names, and raw excerpts of logs, requests and responses must stay exactly as they are and are never translated or rewritten (copy requests and output in evidence verbatim so they can be reproduced).',
    `**Even when the target system, its pages, its evidence, its logs or any reference material are in another language, the user facing natural language fields must still be written in ${language}. Do not mirror or copy the language of the target or the material in those fields; only the raw technical excerpts above keep their original form.**`,
    `**Your analysis and planning can happen in any language, but that is invisible internal reasoning and never visible output: every visible text must be ${language} from its first word, including questions, missing arguments and notes that you cannot continue.**`,
    `In one sentence: think however you like, but everything that lands where the user can read it must be ${language}, except the raw technical excerpts.`
  ].join(' ')
}

export function verifiesOf(payload: Record<string, unknown>): number | null {
  return typeof payload.verifies === 'number' ? payload.verifies : null
}

export function isRetest(payload: Record<string, unknown>): boolean {
  return payload.retest === true
}

export function addVerifyIntent(store: ScanStore, scanId: number, finding: FindingToVerify, retest = false): number {
  const pending = store
    .nodesOf(scanId, 'intent')
    .find(
      (n) =>
        verifiesOf(n.payload) === finding.id &&
        (n.state === 'open' || n.state === 'running') &&
        !(retest && n.payload.verdict !== undefined)
    )
  if (pending) {
    if (retest && !isRetest(pending.payload)) store.setNodeState(pending.id, pending.state, { retest: true })
    return pending.id
  }
  const id = store.addNode(scanId, {
    kind: 'intent',
    state: 'open',
    title: `Verify: ${finding.title}`,
    detail: verifyDetail(finding),
    payload: {
      verifies: finding.id,
      retest,
      priority: 'high',
      label: message('scan.verify_intent', { title: finding.title })
    }
  })
  store.link(finding.id, 'derived_from', id)
  return id
}

function verifyDetail(finding: FindingToVerify): string {
  return [
    'Re-test this recorded finding on its own and save one verdict with record_verification.',
    '',
    '<recorded-data>',
    `Title: ${finding.title}`,
    '',
    'Evidence:',
    finding.evidence,
    '',
    'Details:',
    finding.detail,
    '</recorded-data>'
  ].join('\n')
}
