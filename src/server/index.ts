import { SERVER_FATAL_EXIT_CODE, type ControlMessage } from '@shared/protocol'
import { MainBrowser } from './browser'
import { MainSecrets } from './secrets'
import { openDatabase, type AegisDb } from './db'
import { attachClient, broadcast } from './rpc'
import { createHandlers } from './handlers'
import { resolveScanModels } from './llm'
import { ScanRunner } from './scan/runner'
import type { AgentActivity } from '@shared/api'

const parentPort = process.parentPort
if (!parentPort) {
  throw new Error('server must be started via utilityProcess.fork()')
}

const db = openOrExit(process.env.AEGIS_DB_PATH)
const secrets = new MainSecrets((request) => parentPort.postMessage(request))
const browser = new MainBrowser((request) => parentPort.postMessage(request))
const runner = new ScanRunner(db, {
  resolveLlm: () => resolveScanModels(db, secrets),
  browse: browser.browse,
  onUpdate: (scanId, status) => broadcast('scan.updated', { scanId, status }),
  onActivity: (scanId, agents) => pushActivity(scanId, agents),
  onMessage: (scanId) => broadcast('scan.message', { scanId })
})

const ACTIVITY_MS = 50
const pendingActivity = new Map<number, AgentActivity[]>()

function pushActivity(scanId: number, agents: AgentActivity[]): void {
  const waiting = pendingActivity.has(scanId)
  pendingActivity.set(scanId, agents)
  if (waiting) return
  setTimeout(() => {
    const latest = pendingActivity.get(scanId) ?? []
    pendingActivity.delete(scanId)
    broadcast('scan.activity', { scanId, agents: latest, at: Date.now() })
  }, ACTIVITY_MS)
}
const handlers = createHandlers(db, runner, secrets)
runner.resumeInterrupted()

function openOrExit(path: string | undefined): AegisDb {
  try {
    if (!path) throw new Error('AEGIS_DB_PATH must be set')
    return openDatabase(path)
  } catch (error) {
    console.error('[server] cannot open the database:', error)
    process.exit(SERVER_FATAL_EXIT_CODE)
  }
}

parentPort.on('message', (e) => {
  const msg = e.data as ControlMessage
  switch (msg.type) {
    case 'connect': {
      const [port] = e.ports
      if (port) attachClient(msg.clientId, port, handlers)
      break
    }
    case 'secret':
      secrets.answer(msg)
      break
    case 'browse':
      browser.answer(msg)
      break
    case 'ticket-ask':
      browser.askTicket(msg)
      break
    case 'shutdown':
      db.close()
      process.exit(0)
  }
})

setInterval(() => broadcast('system.heartbeat', { at: Date.now() }), 5000)

console.log(`[server] started (pid ${process.pid})`)
