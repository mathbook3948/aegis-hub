import { app, BrowserWindow, session, type Session, type WebContents } from 'electron'
import type { BrowseJob, BrowseReply, BrowseRequest, BrowseResult } from '@shared/protocol'
import { actionScript, judgeRequest, SNAPSHOT_SCRIPT, toSnapshot } from './browse-policy'

const SETTLE_MS = 1500
const MAX_CONSOLE = 30
const MAX_BLOCKED = 30
const ISOLATED_WORLD = 1999

export function isBrowseRequest(value: unknown): value is BrowseRequest {
  const type = typeof value === 'object' && value !== null ? (value as { type?: unknown }).type : null
  return type === 'browse' || type === 'browse-cancel'
}

export class Browser {
  private readonly idle: Session[] = []
  private created = 0
  private readonly running = new Map<string, () => void>()

  constructor() {
    app.on('select-client-certificate', (event, _contents, _url, _list, callback) => {
      event.preventDefault()
      callback()
    })
  }

  async handle(request: BrowseRequest, generation: number): Promise<BrowseReply | null> {
    const key = `${generation}:${request.id}`
    if (request.type === 'browse-cancel') {
      this.running.get(key)?.()
      return null
    }
    try {
      return { type: 'browse', id: request.id, ok: true, result: await this.browse(key, request.job) }
    } catch (error) {
      return {
        type: 'browse',
        id: request.id,
        ok: false,
        error: error instanceof Error ? error.message : String(error)
      }
    }
  }

  cancelGeneration(generation: number): void {
    for (const [key, cancel] of this.running) if (key.startsWith(`${generation}:`)) cancel()
  }

  private async take(job: BrowseJob): Promise<Session> {
    const ses = this.idle.pop() ?? session.fromPartition(`aegis-browse-${++this.created}`, { cache: false })
    await ses.setProxy({
      proxyRules: `http=127.0.0.1:${job.proxyPort};https=127.0.0.1:${job.proxyPort}`,
      proxyBypassRules: '<-loopback>'
    })
    ses.setPermissionRequestHandler((_wc, _permission, callback) => callback(false))
    ses.setPermissionCheckHandler(() => false)
    ses.setDevicePermissionHandler(() => false)
    ses.setSpellCheckerEnabled(false)
    return ses
  }

  private async release(ses: Session): Promise<void> {
    ses.webRequest.onBeforeRequest((_details, callback) => callback({ cancel: true }))
    ses.webRequest.onCompleted(null)
    ses.removeAllListeners('will-download')
    await ses.clearStorageData()
    await ses.clearCache()
    await ses.clearAuthCache()
    await ses.closeAllConnections()
    this.idle.push(ses)
  }

  private async browse(key: string, job: BrowseJob): Promise<BrowseResult> {
    const ses = await this.take(job)
    let used = 0
    let nextAt = 0
    let budgetHit = false
    let status: number | null = null
    const blocked: string[] = []
    const consoleLines: string[] = []
    const actionErrors: string[] = []

    ses.on('will-download', (event) => event.preventDefault())
    ses.webRequest.onBeforeRequest((details, callback) => {
      const verdict = judgeRequest(details.url, details.method, job, used)
      if (!verdict.allow) {
        if (verdict.reason.includes('budget')) budgetHit = true
        if (blocked.length < MAX_BLOCKED) blocked.push(`${details.method} ${details.url}: ${verdict.reason}`)
        callback({ cancel: true })
        return
      }
      if (!verdict.counted) {
        callback({})
        return
      }
      used += 1
      const wait = Math.max(0, nextAt - Date.now())
      nextAt = Math.max(nextAt, Date.now()) + job.intervalMs
      if (wait === 0) callback({})
      else setTimeout(() => callback({}), wait)
    })
    ses.webRequest.onCompleted({ urls: ['<all_urls>'] }, (details) => {
      if (details.resourceType === 'mainFrame') status = details.statusCode
    })

    const win = new BrowserWindow({
      show: false,
      width: 1280,
      height: 900,
      webPreferences: { session: ses, sandbox: true, contextIsolation: true, nodeIntegration: false, spellcheck: false }
    })
    const contents = win.webContents
    contents.setWebRTCIPHandlingPolicy('disable_non_proxied_udp')
    contents.setWindowOpenHandler(() => ({ action: 'deny' }))
    contents.on('console-message', (event) => {
      if (consoleLines.length < MAX_CONSOLE) consoleLines.push(`${event.level}: ${event.message}`.slice(0, 300))
    })

    let stop: (reason: string) => void = () => undefined
    const stopped = new Promise<never>((_resolve, reject) => {
      stop = (reason) => reject(new Error(reason))
    })
    stopped.catch(() => undefined)
    const timer = setTimeout(() => stop(`the page did not finish within ${job.timeoutMs} ms`), job.timeoutMs)
    this.running.set(key, () => stop('cancelled'))
    const run = <T>(work: Promise<T>) => Promise.race([work, stopped])
    const isolated = (code: string) => run(contents.executeJavaScriptInIsolatedWorld(ISOLATED_WORLD, [{ code }]))

    let error: string | null = null
    let snapshot = toSnapshot(null)
    try {
      try {
        await run(contents.loadURL(job.url))
      } catch (e) {
        if (e instanceof Error && /did not finish|cancelled/.test(e.message)) throw e
        error = e instanceof Error ? e.message : String(e)
        await run(settle(contents))
      }
      for (const action of job.actions) {
        try {
          const failure = (await isolated(actionScript(action))) as unknown
          if (typeof failure === 'string') actionErrors.push(failure.slice(0, 300))
        } catch (e) {
          if (e instanceof Error && /did not finish|cancelled/.test(e.message)) throw e
          actionErrors.push(e instanceof Error ? e.message : String(e))
        }
        await run(settle(contents))
      }
      snapshot = toSnapshot(await isolated(SNAPSHOT_SCRIPT))
    } catch (e) {
      error = e instanceof Error ? e.message : String(e)
    } finally {
      clearTimeout(timer)
      this.running.delete(key)
      const finalUrl = contents.isDestroyed() ? job.url : contents.getURL()
      win.destroy()
      await this.release(ses)
      snapshot.finalUrl ||= finalUrl
    }
    return {
      ...snapshot,
      status,
      console: consoleLines,
      requests: used,
      blocked,
      budgetHit,
      actionErrors,
      error
    }
  }
}

function settle(contents: WebContents): Promise<void> {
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
