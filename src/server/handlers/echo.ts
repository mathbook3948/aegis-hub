import type { HandlerMap } from '../rpc'

export const echoHandlers: Pick<HandlerMap, 'echo.say'> = {
  'echo.say': async ({ text }) => ({ text: `server says: ${text}` })
}
