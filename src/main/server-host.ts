import { join } from 'node:path'
import { MessageChannelMain, app, utilityProcess, type UtilityProcess, type WebContents } from 'electron'
import { IpcChannel } from '@shared/ipc'
import type { ControlMessage } from '@shared/protocol'

export class ServerHost {
  private child: UtilityProcess | null = null
  private nextClientId = 1
  private stopping = false
  private readonly clients = new Set<WebContents>()

  start(): void {
    this.stopping = false
    const child = utilityProcess.fork(join(__dirname, 'server.js'), [], {
      serviceName: 'aegis-hub-server',
      stdio: 'inherit',
      env: childEnv()
    })
    this.child = child

    child.on('exit', (code) => {
      this.child = null
      if (this.stopping) return
      console.error(`[main] server exited (code ${code}), restarting...`)
      setTimeout(() => {
        this.start()
        for (const wc of this.clients) if (!wc.isDestroyed()) this.connect(wc)
      }, 1000)
    })
  }

  connect(wc: WebContents): void {
    if (!this.child) return
    const { port1, port2 } = new MessageChannelMain()
    const msg: ControlMessage = { type: 'connect', clientId: this.nextClientId++ }
    this.child.postMessage(msg, [port1])
    wc.postMessage(IpcChannel.ServerPort, null, [port2])

    if (!this.clients.has(wc)) {
      this.clients.add(wc)
      wc.once('destroyed', () => this.clients.delete(wc))
    }
  }

  stop(): void {
    this.stopping = true
    if (!this.child) return
    const msg: ControlMessage = { type: 'shutdown' }
    this.child.postMessage(msg)
    const child = this.child
    setTimeout(() => child.kill(), 2000)
  }
}

function childEnv(): Record<string, string> {
  const env: Record<string, string> = {}
  for (const [key, value] of Object.entries(process.env)) {
    if (value !== undefined) env[key] = value
  }
  env.AEGIS_DB_PATH = join(app.getPath('userData'), 'aegis.db')
  return env
}
