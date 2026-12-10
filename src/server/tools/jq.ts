import { Worker } from 'node:worker_threads'
import { AppError } from '@shared/i18n/errors'
import { message } from '@shared/i18n/messages'

export const MAX_FILTER = 2000
const TIMEOUT_MS = 10_000
const WORKER_FILE = import.meta.url.endsWith('.ts') ? './jq-worker.ts' : './jq-worker.mjs'

interface JqRun {
  stdout: string
  stderr: string
  exitCode: number
}

export function jsonPart(text: string): string | null {
  const trimmed = text.trimStart()
  if (trimmed.startsWith('{') || trimmed.startsWith('[')) return trimmed
  const match = /^[ \t]*[[{]/m.exec(text)
  return match === null ? null : text.slice(match.index)
}

export async function jq(text: string, filter: string, rawOutput: boolean, signal?: AbortSignal): Promise<string> {
  if (filter.trim() === '' || filter.length > MAX_FILTER) {
    throw new AppError(message('tool.bad_filter', { max: MAX_FILTER }))
  }
  const input = jsonPart(text)
  if (input === null) throw new AppError(message('tool.not_json'))
  const run = await inWorker(input, filter, rawOutput ? ['-r'] : [], signal)
  if (run.exitCode !== 0) throw new AppError(message('tool.jq_failed', { detail: run.stderr.trim().slice(0, 500) }))
  return run.stdout
}

function inWorker(input: string, filter: string, flags: string[], signal?: AbortSignal): Promise<JqRun> {
  signal?.throwIfAborted()
  return new Promise((resolve, reject) => {
    const worker = new Worker(new URL(WORKER_FILE, import.meta.url), {
      workerData: { input, filter, flags },
      resourceLimits: { maxOldGenerationSizeMb: 256 }
    })
    const done = (outcome: () => void) => {
      clearTimeout(timer)
      signal?.removeEventListener('abort', onAbort)
      void worker.terminate()
      outcome()
    }
    const onAbort = () => done(() => reject(signal?.reason))
    const timer = setTimeout(
      () => done(() => reject(new AppError(message('tool.jq_timeout', { seconds: TIMEOUT_MS / 1000 })))),
      TIMEOUT_MS
    )
    signal?.addEventListener('abort', onAbort, { once: true })
    worker.once('message', (run: JqRun) => done(() => resolve(run)))
    worker.once('error', (error) => done(() => reject(error)))
    worker.once('exit', (code) =>
      done(() => reject(new AppError(message('tool.jq_failed', { detail: `jq stopped with code ${code}` }))))
    )
  })
}
