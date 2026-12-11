import { app, BrowserWindow, session, type Session, type WebContents } from 'electron'
import type {
  BrowseCall,
  BrowseCookie,
  BrowseJob,
  BrowseReply,
  BrowseRequest,
  BrowseResult,
  TicketAsk
} from '@shared/protocol'
import {
  actionScript,
  clip,
  isNoModalsWarning,
  judgeRequest,
  SNAPSHOT_SCRIPT,
  toSnapshot,
  withoutModals
} from './browse-policy'

const SETTLE_MS = 1500
const SNAPSHOT_GRACE_MS = 2000
const MAX_CONSOLE = 30
const MAX_BLOCKED = 30
const MAX_CALLS = 100
const MAX_SCRIPTS = 50
const ISOLATED_WORLD = 1999
const EVAL_CHARS = 4000

type PostToServer = (message: TicketAsk) => void

class Stopped extends Error {}

export function isBrowseRequest(value: unknown): value is BrowseRequest {
  const type = typeof value === 'object' && value !== null ? (value as { type?: unknown }).type : null
  return type === 'browse' || type === 'browse-cancel' || type === 'ticket-answer'
}

export class Browser {
  private readonly idle: Session[] = []
  private created = 0
  private readonly running = new Map<string, (reason: string) => void>()
  private readonly cancelled = new Set<string>()
  private readonly tickets = new Map<string, (refusal: string | null) => void>()
  private nextTicket = 1

  constructor() {
    app.on('select-client-certificate', (event, _contents, _url, _list, callback) => {
      event.preventDefault()
      callback()
    })
  }

  async handle(request: BrowseRequest, generation: number, post: PostToServer): Promise<BrowseReply | null> {
    const key = `${generation}:${request.id}`
    if (request.type === 'ticket-answer') {
      const ticketKey = `${key}:${request.ticket}`
      this.tickets.get(ticketKey)?.(request.ok ? null : (request.reason ?? 'refused'))
      this.tickets.delete(ticketKey)
      return null
    }
    if (request.type === 'browse-cancel') {
      const stop = this.running.get(key)
      if (stop) stop('cancelled')
      else this.cancelled.add(key)
      return null
    }
    try {
      const ask = (ticket: number) => post({ type: 'ticket-ask', id: request.id, ticket })
      return { type: 'browse', id: request.id, ok: true, result: await this.browse(key, request.job, ask) }
    } catch (error) {
      return {
        type: 'browse',
        id: request.id,
        ok: false,
        error: clip(error instanceof Error ? error.message : String(error))
      }
    } finally {
      this.cancelled.delete(key)
    }
  }

  cancelGeneration(generation: number): void {
    for (const [key, stop] of this.running) if (key.startsWith(`${generation}:`)) stop('the server stopped')
    for (const key of this.cancelled) if (key.startsWith(`${generation}:`)) this.cancelled.delete(key)
  }

  private async take(job: BrowseJob): Promise<Session> {
    const ses = this.idle.pop() ?? session.fromPartition(`aegis-browse-${++this.created}`, { cache: false })
    await ses.setProxy({ proxyRules: `http://127.0.0.1:${job.proxyPort}`, proxyBypassRules: '<-loopback>' })
    ses.setPermissionRequestHandler((_wc, _permission, callback) => callback(false))
    ses.setPermissionCheckHandler(() => false)
    ses.setDevicePermissionHandler(() => false)
    ses.setSpellCheckerEnabled(false)
    return ses
  }

  private async release(ses: Session): Promise<void> {
    ses.webRequest.onBeforeRequest((_details, callback) => callback({ cancel: true }))
    ses.webRequest.onHeadersReceived(null)
    ses.webRequest.onCompleted(null)
    ses.removeAllListeners('will-download')
    try {
      await ses.clearStorageData()
      await ses.clearCache()
      await ses.clearAuthCache()
      await ses.closeAllConnections()
      this.idle.push(ses)
    } catch (error) {
      console.error('[main] dropping a browse session that could not be cleared:', error)
    }
  }

  private async browse(key: string, job: BrowseJob, ask: (ticket: number) => void): Promise<BrowseResult> {
    if (this.cancelled.has(key)) throw new Error('cancelled')
    const ses = await this.take(job)
    let used = 0
    let status: number | null = null
    const blocked: string[] = []
    const calls: BrowseCall[] = []
    const scripts: string[] = []
    const consoleLines: string[] = []
    const actionErrors: string[] = []
    const evaluations: string[] = []
    let cookies: BrowseCookie[] = []
    const waiting = new Set<string>()
    const block = (line: string) => {
      if (blocked.length < MAX_BLOCKED) blocked.push(clip(line))
    }

    ses.on('will-download', (event) => event.preventDefault())
    ses.webRequest.onBeforeRequest((details, callback) => {
      const verdict = judgeRequest(details.url, details.method, job, used)
      if (!verdict.allow) {
        block(`${details.method} ${details.url}: ${verdict.reason}`)
        callback({ cancel: true })
        return
      }
      if (!verdict.counted) {
        callback({})
        return
      }
      used += 1
      const ticket = this.nextTicket++
      const ticketKey = `${key}:${ticket}`
      waiting.add(ticketKey)
      this.tickets.set(ticketKey, (refusal) => {
        waiting.delete(ticketKey)
        if (refusal === null) {
          callback({})
          return
        }
        used -= 1
        block(`${details.method} ${details.url}: ${refusal}`)
        callback({ cancel: true })
      })
      ask(ticket)
    })
    ses.webRequest.onHeadersReceived((details, callback) => {
      const isFrame = details.resourceType === 'mainFrame' || details.resourceType === 'subFrame'
      callback(isFrame ? { responseHeaders: withoutModals(details.responseHeaders) } : {})
    })
    ses.webRequest.onCompleted({ urls: ['<all_urls>'] }, (details) => {
      if (details.resourceType === 'mainFrame') status = details.statusCode
      if (details.resourceType === 'xhr' && calls.length < MAX_CALLS)
        calls.push({ method: details.method, url: clip(details.url, 2000), status: details.statusCode })
      if (details.resourceType === 'script' && scripts.length < MAX_SCRIPTS && !scripts.includes(details.url))
        scripts.push(clip(details.url, 2000))
    })

    const win = new BrowserWindow({
      show: false,
      width: 1280,
      height: 900,
      webPreferences: {
        session: ses,
        sandbox: true,
        contextIsolation: true,
        nodeIntegration: false,
        spellcheck: false,
        disableDialogs: true
      }
    })
    const contents = win.webContents
    contents.setWebRTCIPHandlingPolicy('disable_non_proxied_udp')
    contents.setWindowOpenHandler(() => ({ action: 'deny' }))
    contents.on('console-message', (event) => {
      if (consoleLines.length < MAX_CONSOLE && !isNoModalsWarning(event.message))
        consoleLines.push(clip(`${event.level}: ${event.message}`))
    })

    let stop: (reason: string) => void = () => undefined
    const stopped = new Promise<never>((_resolve, reject) => {
      stop = (reason) => reject(new Stopped(reason))
    })
    stopped.catch(() => undefined)
    const timer = setTimeout(() => stop(`the page did not finish within ${job.timeoutMs} ms`), job.timeoutMs)
    this.running.set(key, stop)
    if (this.cancelled.has(key)) stop('cancelled')
    const run = <T>(work: Promise<T>) => Promise.race([work, stopped])
    const isolated = (code: string) => contents.executeJavaScriptInIsolatedWorld(ISOLATED_WORLD, [{ code }])

    let error: string | null = null
    let snapshot = toSnapshot(null)
    try {
      for (const cookie of job.cookies) {
        try {
          await ses.cookies.set({ url: job.url, path: '/', ...cookie })
        } catch (e) {
          actionErrors.push(clip(`cookie ${cookie.name}: ${e instanceof Error ? e.message : String(e)}`))
        }
      }
      try {
        await run(contents.loadURL(job.url))
      } catch (e) {
        if (e instanceof Stopped) throw e
        error = clip(e instanceof Error ? e.message : String(e))
        await run(settle(contents))
      }
      for (const action of job.actions) {
        try {
          if (action.type === 'evaluate') {
            evaluations.push(clip(describeValue(await run(contents.executeJavaScript(action.expression))), EVAL_CHARS))
          } else {
            const failure = (await run(isolated(actionScript(action)))) as unknown
            if (typeof failure === 'string') actionErrors.push(clip(failure))
          }
        } catch (e) {
          if (e instanceof Stopped) throw e
          actionErrors.push(clip(e instanceof Error ? e.message : String(e)))
        }
        await run(settle(contents))
      }
      snapshot = toSnapshot(await run(isolated(SNAPSHOT_SCRIPT)))
    } catch (e) {
      error = clip(e instanceof Error ? e.message : String(e))
      if (e instanceof Stopped && !contents.isDestroyed() && e.message.startsWith('the page did not finish')) {
        snapshot = toSnapshot(await withTimeout(isolated(SNAPSHOT_SCRIPT), SNAPSHOT_GRACE_MS).catch(() => null))
      }
    } finally {
      clearTimeout(timer)
      this.running.delete(key)
      for (const ticketKey of waiting) {
        this.tickets.get(ticketKey)?.('the page call is over')
        this.tickets.delete(ticketKey)
      }
      snapshot.finalUrl ||= clip(contents.isDestroyed() ? job.url : contents.getURL(), 2000)
      if (!win.isDestroyed()) win.destroy()
      cookies = (await ses.cookies.get({}).catch(() => [])).map(({ name, value }) => ({ name, value }))
      await this.release(ses)
    }
    return {
      ...snapshot,
      status,
      console: consoleLines,
      requests: used,
      calls,
      scripts,
      blocked,
      actionErrors,
      evaluations,
      cookies,
      error
    }
  }
}

function describeValue(value: unknown): string {
  return typeof value === 'string' ? value : (JSON.stringify(value) ?? String(value))
}

function withTimeout<T>(work: Promise<T>, ms: number): Promise<T> {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('timed out')), ms)
    work.then(
      (value) => {
        clearTimeout(timer)
        resolve(value)
      },
      (error: unknown) => {
        clearTimeout(timer)
        reject(error instanceof Error ? error : new Error(String(error)))
      }
    )
  })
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
