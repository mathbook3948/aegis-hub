import { CUSTOM_PROVIDER } from '@shared/api'

const LABELS: Record<string, string> = {
  anthropic: 'Anthropic',
  openai: 'OpenAI',
  google: 'Google Gemini',
  'google-vertex': 'Google Vertex AI',
  'amazon-bedrock': 'Amazon Bedrock',
  'azure-openai-responses': 'Azure OpenAI',
  'openai-codex': 'OpenAI Codex',
  deepseek: 'DeepSeek',
  'github-copilot': 'GitHub Copilot',
  xai: 'xAI Grok',
  groq: 'Groq',
  cerebras: 'Cerebras',
  openrouter: 'OpenRouter',
  'vercel-ai-gateway': 'Vercel AI Gateway',
  zai: 'Z.ai',
  mistral: 'Mistral',
  minimax: 'MiniMax',
  'minimax-cn': 'MiniMax (China)',
  moonshotai: 'Moonshot AI',
  'moonshotai-cn': 'Moonshot AI (China)',
  huggingface: 'Hugging Face',
  fireworks: 'Fireworks',
  opencode: 'OpenCode',
  'opencode-go': 'OpenCode Go',
  'kimi-coding': 'Kimi Coding',
  'cloudflare-workers-ai': 'Cloudflare Workers AI',
  'cloudflare-ai-gateway': 'Cloudflare AI Gateway',
  xiaomi: 'Xiaomi',
  'xiaomi-token-plan-cn': 'Xiaomi Token Plan (China)',
  'xiaomi-token-plan-ams': 'Xiaomi Token Plan (Amsterdam)',
  'xiaomi-token-plan-sgp': 'Xiaomi Token Plan (Singapore)'
}

const FIRST = ['anthropic', 'openai', 'google', CUSTOM_PROVIDER]

export function providerLabel(id: string, customLabel: string): string {
  return id === CUSTOM_PROVIDER ? customLabel : (LABELS[id] ?? id)
}

export function sortProviders(ids: string[]): string[] {
  const rank = (id: string) => (FIRST.includes(id) ? FIRST.indexOf(id) : FIRST.length)
  return [...ids].sort((a, b) => rank(a) - rank(b) || a.localeCompare(b))
}
