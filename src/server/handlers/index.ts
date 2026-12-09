import type { HandlerMap } from '../rpc'
import { systemHandlers } from './system'
import { echoHandlers } from './echo'

export const handlers: HandlerMap = {
  ...systemHandlers,
  ...echoHandlers
}
