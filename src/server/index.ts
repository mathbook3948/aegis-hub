import { SERVER_FATAL_EXIT_CODE, type ControlMessage } from '@shared/protocol'
import { openDatabase, type AegisDb } from './db'
import { attachClient, broadcast } from './rpc'
import { createHandlers } from './handlers'

const parentPort = process.parentPort
if (!parentPort) {
  throw new Error('server must be started via utilityProcess.fork()')
}

const db = openOrExit(process.env.AEGIS_DB_PATH)
const handlers = createHandlers(db)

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
    case 'shutdown':
      db.close()
      process.exit(0)
  }
})

setInterval(() => broadcast('system.heartbeat', { at: Date.now() }), 5000)

console.log(`[server] started (pid ${process.pid})`)
