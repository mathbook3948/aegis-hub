import { BrowserWindow, session } from 'electron'
import type { BrowseJob, BrowseReply, BrowseRequest, BrowseResult } from '@shared/protocol'
import { actionScript, judgeRequest, SNAPSHOT_SCRIPT } from './browse-policy'

const SETTLE_MS = 1500
const MAX_CONSOLE = 30
const MAX_BLOCKED = 30

interface Snapshot {
  title: string
  finalUrl: string
  text: string
  links: string[]
  forms: BrowseResult['forms']
}

export function isBrowseRequest(value: unknown): value is BrowseRequest {
  const type = typeof value === 'object' && value !== null ? (value as { type?: unknown }).type : null
  return type === 'browse' || type === 'browse-cancel'
}

export class Browser {
  private nextPartition = 1
  private readonly running = new Map<number, () => void>()

  async handle(request: BrowseRequest): Promise<BrowseReply | null> {
    if (request.type === 'browse-cancel') {
      this.running.get(request.id)?.()
      return null
    }
    try {
      return { type: 'browse', id: request.id, ok: true, result: await this.browse(request.id, request.job) }
    } catch (error) {
      return {
        type: 'browse',
        id: request.id,
        ok: false,
        error: error instanceof Error ? error.message : String(error)
      }
    }
  }

  private async browse(id: number, job: BrowseJob): Promise<BrowseResult> {
    const ses = session.fromPartition(`aegis-browse-${this.nextPartition++}`, { cache: false })
    let used = 0
    let status: number | null = null
    const blocked: string[] = []
    const consoleLines: string[] = []
    const actionErrors: string[] = []

    ses.setPermissionRequestHandler((_wc, _permission, callback) => callback(false))
    ses.on('will-download', (event) => event.preventDefault())
    ses.webRequest.onBeforeRequest((details, callback) => {
      const verdict = judgeRequest(details.url, details.method, job, used)
      if (verdict.allow) {
        if (verdict.counted) used += 1
        callback({})
      } else {
        if (blocked.length < MAX_BLOCKED) blocked.push(`${details.method} ${details.url}: ${verdict.reason}`)
        callback({ cancel: true })
      }
    })
    ses.webRequest.onCompleted({ urls: ['<all_urls>'] }, (details) => {
      if (details.resourceType === 'mainFrame') status = details.statusCode
    })

    const win = new BrowserWindow({
      show: false,
      width: 1280,
      height: 900,
      webPreferences: { session: ses, sandbox: true, contextIsolation: true, nodeIntegration: false }
    })
    const contents = win.webContents
    contents.setWindowOpenHandler(() => ({ action: 'deny' }))
    contents.on('console-message', (event) => {
      if (consoleLines.length < MAX_CONSOLE) consoleLines.push(`${event.level}: ${event.message}`.slice(0, 300))
    })

    let stop: (reason: string) => void = () => undefined
    const stopped = new Promise<never>((_resolve, reject) => {
      stop = (reason) => reject(new Error(reason))
    })
    const timer = setTimeout(() => stop(`the page did not finish within ${job.timeoutMs} ms`), job.timeoutMs)
    this.running.set(id, () => stop('cancelled'))

    const result = (snapshot: Snapshot | null, error: string | null): BrowseResult => ({
      finalUrl: snapshot?.finalUrl ?? contents.getURL(),
      status,
      title: snapshot?.title ?? '',
      text: snapshot?.text ?? '',
      links: snapshot?.links ?? [],
      forms: snapshot?.forms ?? [],
      console: consoleLines,
      requests: used,
      blocked,
      actionErrors,
      error
    })

    try {
      await Promise.race([contents.loadURL(job.url), stopped])
      for (const action of job.actions) {
        const failure = (await Promise.race([contents.executeJavaScript(actionScript(action)), stopped])) as
          | string
          | null
        if (failure) actionErrors.push(failure)
        await Promise.race([settle(contents), stopped])
      }
      const snapshot = (await Promise.race([contents.executeJavaScript(SNAPSHOT_SCRIPT), stopped])) as Snapshot
      return result(snapshot, null)
    } catch (error) {
      return result(null, error instanceof Error ? error.message : String(error))
    } finally {
      clearTimeout(timer)
      this.running.delete(id)
      stopped.catch(() => undefined)
      win.destroy()
      ses.webRequest.onBeforeRequest(null)
      ses.webRequest.onCompleted(null)
      void ses.clearStorageData()
    }
  }
}

function settle(contents: Electron.WebContents): Promise<void> {
  return new Promise((resolve) => {
    const done = () => {
      clearTimeout(timer)
      contents.removeListener('did-stop-loading', done)
      resolve()
    }
    const timer = setTimeout(done, SETTLE_MS)
    contents.once('did-stop-loading', done)
  })
}
