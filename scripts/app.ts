import { execFileSync, spawn } from 'node:child_process'
import { closeSync, existsSync, mkdirSync, openSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { dirname, join, resolve } from 'node:path'
import { setTimeout as sleep } from 'node:timers/promises'
import { chromium, type Page } from '@playwright/test'

type InvokeResult = { ok: true; result: unknown } | { ok: false; error: unknown }
declare const window: { bridge: { invoke(method: string, params?: unknown): Promise<InvokeResult> } }

interface State {
  pid: number
  port: number
  startedAt: string
}

interface Instance {
  name: string
  dir: string
  profile: string
  statePath: string
  logPath: string
  evidence: string
}

interface Command {
  usage: string
  run(args: string[], inst: Instance): Promise<void>
}

const ROOT = resolve(import.meta.dirname, '..')

function instanceFor(name: string): Instance {
  const dir = join(ROOT, '.agent', name)
  return {
    name,
    dir,
    profile: join(dir, 'profile'),
    statePath: join(dir, 'state.json'),
    logPath: join(dir, 'app.log'),
    evidence: join(dir, 'evidence')
  }
}

function isAlive(pid: number): boolean {
  try {
    process.kill(pid, 0)
    return true
  } catch {
    return false
  }
}

function readState(inst: Instance): State | null {
  if (!existsSync(inst.statePath)) return null
  const raw: unknown = JSON.parse(readFileSync(inst.statePath, 'utf8'))
  const s = raw as Partial<State>
  if (typeof s.pid !== 'number' || typeof s.port !== 'number' || typeof s.startedAt !== 'string') {
    throw new Error(`${inst.statePath} is malformed, delete it or run stop`)
  }
  return s as State
}

function requireState(inst: Instance): State {
  const state = readState(inst)
  if (!state) throw new Error(`instance "${inst.name}" is not launched, run: node scripts/app.ts launch`)
  return state
}

async function withPage<T>(inst: Instance, fn: (page: Page) => Promise<T>): Promise<T> {
  const { port } = requireState(inst)
  const browser = await chromium.connectOverCDP(`http://127.0.0.1:${port}`)
  try {
    const page = browser.contexts()[0]?.pages()[0]
    if (!page) throw new Error('no page is open in the instance')
    return await fn(page)
  } finally {
    await browser.close()
  }
}

function ping(page: Page): Promise<unknown> {
  return page.evaluate(async () => {
    const reply = await window.bridge.invoke('system.ping')
    return reply.ok ? reply.result : null
  })
}

async function waitFor<T>(what: string, timeoutMs: number, probe: () => Promise<T | null | undefined>): Promise<T> {
  const deadline = Date.now() + timeoutMs
  let lastError = ''
  while (Date.now() < deadline) {
    try {
      const value = await probe()
      if (value !== null && value !== undefined) return value
    } catch (e) {
      lastError = (e as Error).message
    }
    await sleep(250)
  }
  throw new Error(`timed out after ${timeoutMs}ms waiting for ${what}${lastError ? `: ${lastError}` : ''}`)
}

function readPort(inst: Instance): number | null {
  const file = join(inst.profile, 'DevToolsActivePort')
  if (!existsSync(file)) return null
  const port = Number(readFileSync(file, 'utf8').split('\n')[0])
  return Number.isInteger(port) && port > 0 ? port : null
}

function stamp(): string {
  return new Date().toISOString().replace(/[:.]/g, '-')
}

function need(args: string[], index: number, usage: string): string {
  const value = args[index]
  if (value === undefined) throw new Error(`missing argument, usage: ${usage}`)
  return value
}

function print(value: unknown) {
  console.log(typeof value === 'string' ? value : JSON.stringify(value, null, 2))
}

async function terminate(pid: number, graceMs: number) {
  process.kill(pid, 'SIGTERM')
  const deadline = Date.now() + graceMs
  while (isAlive(pid) && Date.now() < deadline) await sleep(100)
  if (isAlive(pid)) process.kill(pid, 'SIGKILL')
}

async function launch(_args: string[], inst: Instance) {
  const existing = readState(inst)
  if (existing && isAlive(existing.pid)) {
    throw new Error(`instance "${inst.name}" is already running with pid ${existing.pid}, run stop first`)
  }
  execFileSync('npx', ['electron-vite', 'build'], { cwd: ROOT, stdio: ['ignore', 2, 2] })
  rmSync(inst.profile, { recursive: true, force: true })
  rmSync(inst.statePath, { force: true })
  mkdirSync(inst.profile, { recursive: true })
  mkdirSync(inst.evidence, { recursive: true })

  const electron = createRequire(import.meta.url)('electron') as string
  const log = openSync(inst.logPath, 'a')
  const child = spawn(
    electron,
    ['.', `--user-data-dir=${inst.profile}`, '--hidden-window', '--remote-debugging-port=0'],
    { cwd: ROOT, detached: true, stdio: ['ignore', log, log] }
  )
  closeSync(log)
  child.unref()
  const pid = child.pid
  if (pid === undefined) throw new Error('electron failed to spawn')

  try {
    const port = await waitFor('DevToolsActivePort', 30_000, async () => (isAlive(pid) ? readPort(inst) : null))
    const browser = await chromium.connectOverCDP(`http://127.0.0.1:${port}`)
    try {
      await waitFor('window.bridge system.ping', 30_000, async () => {
        const page = browser.contexts()[0]?.pages()[0]
        return page ? ping(page) : null
      })
    } finally {
      await browser.close()
    }
    const state: State = { pid, port, startedAt: new Date().toISOString() }
    writeFileSync(inst.statePath, JSON.stringify(state, null, 2))
    print(`launched ${inst.name} pid=${pid} port=${port}`)
  } catch (e) {
    if (isAlive(pid)) await terminate(pid, 2000)
    rmSync(inst.profile, { recursive: true, force: true })
    throw e
  }
}

async function doctor(_args: string[], inst: Instance) {
  const state = readState(inst)
  const checks: [string, () => Promise<string>][] = [
    [
      'state',
      async () => {
        if (!state) throw new Error('no state.json, run launch')
        return `pid=${state.pid} port=${state.port} startedAt=${state.startedAt}`
      }
    ],
    [
      'process alive',
      async () => {
        if (!state || !isAlive(state.pid)) throw new Error(`pid ${state?.pid} is not running`)
        return `pid ${state.pid}`
      }
    ],
    [
      'cdp reachable',
      async () => {
        const res = await fetch(`http://127.0.0.1:${state?.port}/json/version`)
        if (!res.ok) throw new Error(`HTTP ${res.status}`)
        return ((await res.json()) as { Browser: string }).Browser
      }
    ],
    ['page title', () => withPage(inst, async (page) => `"${await page.title()}"`)],
    ['ping roundtrip', () => withPage(inst, async (page) => JSON.stringify(await ping(page)))]
  ]
  for (const [name, check] of checks) {
    try {
      print(`ok   ${name}: ${await check()}`)
    } catch (e) {
      console.error(`FAIL ${name}: ${(e as Error).message}`)
      process.exitCode = 1
      return
    }
  }
}

async function shot(args: string[], inst: Instance) {
  const file = resolve(args[0] ?? join(inst.evidence, `${stamp()}.png`))
  mkdirSync(dirname(file), { recursive: true })
  await withPage(inst, (page) => page.screenshot({ path: file }))
  print(file)
}

async function stop(_args: string[], inst: Instance) {
  const state = readState(inst)
  if (state && isAlive(state.pid)) await terminate(state.pid, 5000)
  rmSync(inst.profile, { recursive: true, force: true })
  rmSync(inst.statePath, { force: true })
  print(state ? `stopped ${inst.name} pid=${state.pid}` : `instance "${inst.name}" had no state, nothing to stop`)
}

const COMMANDS: Record<string, Command> = {
  launch: { usage: 'launch', run: launch },
  doctor: { usage: 'doctor', run: doctor },
  shot: { usage: 'shot [file]', run: shot },
  click: {
    usage: 'click <selector>',
    run: (args, inst) =>
      withPage(inst, (page) => page.locator(need(args, 0, 'click <selector>')).click()).then(() => print('clicked'))
  },
  fill: {
    usage: 'fill <selector> <text>',
    run: (args, inst) =>
      withPage(inst, (page) =>
        page.locator(need(args, 0, 'fill <selector> <text>')).fill(need(args, 1, 'fill <selector> <text>'))
      ).then(() => print('filled'))
  },
  press: {
    usage: 'press <selector> <key>',
    run: (args, inst) =>
      withPage(inst, (page) =>
        page.locator(need(args, 0, 'press <selector> <key>')).press(need(args, 1, 'press <selector> <key>'))
      ).then(() => print('pressed'))
  },
  text: {
    usage: 'text [selector]',
    run: async (args, inst) => print(await withPage(inst, (page) => page.locator(args[0] ?? 'body').innerText()))
  },
  wait: {
    usage: 'wait <selector> [timeoutMs]',
    run: (args, inst) =>
      withPage(inst, (page) =>
        page.locator(need(args, 0, 'wait <selector> [timeoutMs]')).waitFor({ timeout: Number(args[1] ?? 10_000) })
      ).then(() => print('visible'))
  },
  call: {
    usage: 'call <method> [jsonParams]',
    run: async (args, inst) => {
      const method = need(args, 0, 'call <method> [jsonParams]')
      const params: unknown = args[1] === undefined ? undefined : JSON.parse(args[1])
      const result = await withPage(inst, (page) =>
        page.evaluate(([m, p]) => window.bridge.invoke(m as string, p), [method, params] as const)
      )
      print(result ?? null)
    }
  },
  eval: {
    usage: 'eval <js expression>',
    run: async (args, inst) => {
      const js = need(args, 0, 'eval <js expression>')
      print((await withPage(inst, (page) => page.evaluate(`(async () => (${js}))()`))) ?? null)
    }
  },
  logs: {
    usage: 'logs [lines]',
    run: async (args, inst) => {
      if (!existsSync(inst.logPath)) throw new Error(`no log at ${inst.logPath}`)
      const lines = readFileSync(inst.logPath, 'utf8').split('\n')
      print(lines.slice(-Number(args[0] ?? 50) - 1).join('\n'))
    }
  },
  stop: { usage: 'stop', run: stop }
}

function parseArgv(argv: string[]): { name: string; rest: string[] } {
  const rest = [...argv]
  const i = rest.indexOf('--name')
  if (i === -1) return { name: 'default', rest }
  const name = rest[i + 1]
  if (!name || !/^[\w-]+$/.test(name)) throw new Error('--name needs a value of letters, digits, _ or -')
  rest.splice(i, 2)
  return { name, rest }
}

async function main() {
  const { name, rest } = parseArgv(process.argv.slice(2))
  const [cmd, ...args] = rest
  const command = cmd ? COMMANDS[cmd] : undefined
  if (!command) {
    console.error(
      `usage: node scripts/app.ts [--name <instance>] <command>\n${Object.values(COMMANDS)
        .map((c) => `  ${c.usage}`)
        .join('\n')}`
    )
    process.exitCode = 2
    return
  }
  await command.run(args, instanceFor(name))
}

main().catch((e: Error) => {
  console.error(e.message)
  process.exitCode = 1
})
