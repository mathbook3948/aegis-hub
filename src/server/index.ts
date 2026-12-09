import type { ControlMessage } from '@shared/protocol'
import { attachClient, broadcast } from './rpc'
import { handlers } from './handlers'

const parentPort = process.parentPort
if (!parentPort) {
  throw new Error('server must be started via utilityProcess.fork()')
}

parentPort.on('message', (e) => {
  const msg = e.data as ControlMessage
  switch (msg.type) {
    case 'connect': {
      const [port] = e.ports
      if (port) attachClient(msg.clientId, port, handlers)
      break
    }
    case 'shutdown':
      process.exit(0)
  }
})

setInterval(() => broadcast('system.heartbeat', { at: Date.now() }), 5000)

console.log(`[server] started (pid ${process.pid})`)
