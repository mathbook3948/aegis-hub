import { join } from 'node:path'
import { MessageChannelMain, app, utilityProcess, type UtilityProcess, type WebContents } from 'electron'
import { IpcChannel } from '@shared/ipc'
import { SERVER_FATAL_EXIT_CODE, type ControlMessage } from '@shared/protocol'
import { Browser, isBrowseRequest } from './browser'
import { answerSecret, isSecretRequest } from './secrets'

export class ServerHost {
  private child: UtilityProcess | null = null
  private nextClientId = 1
  private stopping = false
  private readonly clients = new Set<WebContents>()
  private readonly browser = new Browser()
  private generation = 0

  start(): void {
    this.stopping = false
    const child = utilityProcess.fork(join(__dirname, 'server.mjs'), [], {
      serviceName: 'aegis-hub-server',
      stdio: 'inherit',
      env: { ...process.env, AEGIS_DB_PATH: join(app.getPath('userData'), 'aegis.db') }
    })
    this.child = child
    const generation = ++this.generation

    child.on('message', (message: unknown) => {
      const answering = isSecretRequest(message)
        ? answerSecret(message)
        : isBrowseRequest(message)
          ? this.browser.handle(message, generation, (ask) => {
              if (this.child === child) child.postMessage(ask)
            })
          : null
      void answering?.then((reply) => {
        if (reply && this.child === child) child.postMessage(reply)
      })
    })

    child.on('exit', (code) => {
      this.child = null
      this.browser.cancelGeneration(generation)
      if (this.stopping) return
      if (code === SERVER_FATAL_EXIT_CODE) {
        console.error('[main] server failed to start, not restarting')
        return
      }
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
