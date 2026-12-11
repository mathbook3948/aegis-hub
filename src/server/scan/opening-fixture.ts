import {
  fauxAssistantMessage,
  fauxText,
  fauxToolCall,
  type FauxResponseFactory,
  type registerFauxProvider
} from '@mariozechner/pi-ai'

type Faux = ReturnType<typeof registerFauxProvider>

const OPENING = ['"frontier_open":0', '"running_intents":[]', '"done_intents_total":0']

function opensWithRecon(response: FauxResponseFactory): FauxResponseFactory {
  return (context, options, state, model) => {
    const first = context.messages[0]
    const input =
      first?.role !== 'user'
        ? ''
        : typeof first.content === 'string'
          ? first.content
          : first.content.map((part) => (part.type === 'text' ? part.text : '')).join('')
    if (!context.systemPrompt?.startsWith('You are the "planner"') || !OPENING.every((part) => input.includes(part)))
      return response(context, options, state, model)
    return context.messages.at(-1)?.role === 'user'
      ? fauxAssistantMessage([fauxToolCall('add_intent', { summary: 'Recon', detail: 'Map the host.' })], {
          stopReason: 'toolUse'
        })
      : fauxAssistantMessage([fauxText('opened')])
  }
}

export function openWithRecon(faux: Faux): Faux['setResponses'] {
  const setResponses = faux.setResponses.bind(faux)
  faux.setResponses = (responses) =>
    setResponses(responses.map((r) => (typeof r === 'function' ? opensWithRecon(r) : r)))
  return setResponses
}
