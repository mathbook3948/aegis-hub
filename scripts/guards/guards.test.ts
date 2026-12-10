import { expect, test } from 'vitest'
import { parseDoc, renderIndex } from './docs.ts'
import { forbiddenCharsIn } from './forbidden-chars.ts'
import { channelsIn } from './ipc-surface.ts'
import { networkAccessIn } from './network-access.ts'
import { violationsIn } from './process-boundaries.ts'
import { effectUsesIn, effectViolations } from './react-effects.ts'
import { strayEntries } from './root-entries.ts'

const DOC = [
  '# 제목',
  '',
  '요약이다.',
  '',
  '## 배경',
  '',
  '배경.',
  '',
  '## 내용',
  '',
  '- 결정한다.',
  '',
  '## 미정',
  '',
  '없음',
  ''
].join('\n')

test('docs: accepts a doc in the template', () => {
  const parsed = parseDoc('architecture/topic.md', DOC)
  if (!parsed.ok) throw new Error('doc in the template was rejected')
  expect(renderIndex([parsed.doc]).includes('- [제목](architecture/topic.md): 요약이다.')).toBe(true)
})

test('docs: rejects bad paths, missing sections, reasons and two sentences', () => {
  const bad = DOC.replace('## 미정', '## 기타').replace('- 결정한다.', '- 빠르기 때문에 쓴다. 그리고 또 쓴다.')
  const parsed = parseDoc('Architecture/topic.md', bad)
  if (parsed.ok) throw new Error('bad doc was accepted')
  expect(parsed.problems.length).toBe(4)
})

test('forbidden-chars: reports the line and name', () => {
  expect(forbiddenCharsIn('ok\na \u2014 b')).toEqual([{ line: 2, name: 'em dash' }])
})

test('root-entries: reports each unlisted root entry once', () => {
  expect(strayEntries(['src/a.ts', 'tmp/a', 'tmp/b'], ['src'])).toEqual([
    'tmp is not listed in guards/root-entries.txt'
  ])
})

test('ipc-surface: reads channel values', () => {
  expect(channelsIn("export const C = { A: 'a:b', B: 'c:d' } as const")).toEqual(['a:b', 'c:d'])
})

test('process-boundaries: blocks cross-process imports', () => {
  expect(violationsIn('src/renderer/src/App.tsx', "import { x } from '../../main/window'").length).toBe(1)
  expect(violationsIn('src/renderer/src/App.tsx', "import { ipcRenderer } from 'electron'").length).toBe(1)
  expect(violationsIn('src/shared/api.ts', "import { readFile } from 'node:fs'").length).toBe(1)
  expect(violationsIn('src/server/rpc.ts', "import { app } from 'electron'").length).toBe(1)
  expect(violationsIn('src/preload/index.ts', "import fs from 'fs'").length).toBe(1)
})

test('process-boundaries: allows type-only escapes and own zones', () => {
  expect(violationsIn('src/server/rpc.ts', "import type { MessagePortMain } from 'electron'")).toEqual([])
  expect(violationsIn('src/renderer/src/lib/server.ts', "import type { X } from '@shared/api'")).toEqual([])
  expect(violationsIn('src/main/index.ts', "import { ServerHost } from './server-host'")).toEqual([])
})

test('network-access: allows network code only in server tools and tests', () => {
  const code = "import { request } from 'node:https'\nconst r = await fetch(url)\n"
  expect(networkAccessIn('src/server/scan/agent.ts', code).length).toBe(2)
  expect(networkAccessIn('src/renderer/src/App.tsx', "import { chromium } from 'playwright'\n").length).toBe(1)
  expect(networkAccessIn('src/server/tools/curl.ts', code)).toEqual([])
  expect(networkAccessIn('src/server/tools/curl.test.ts', code)).toEqual([])
  expect(
    networkAccessIn('src/server/handlers/target.ts', "import type { Fetch } from '../tools/curl'\nprefetch(x)\n")
  ).toEqual([])
  expect(networkAccessIn('src/server/x.ts', "import type { Server } from 'node:http'\n")).toEqual([])
  expect(networkAccessIn('src/main/a.ts', "globalThis.fetch(u)\nconst h = require('node:http')\n").length).toBe(2)
  expect(networkAccessIn('src/main/b.ts', "import { app, net } from 'electron'\nnew WebSocket(u)\n").length).toBe(2)
})

test('react-effects: names the top-level function that calls each effect hook', () => {
  const code = [
    "import { useEffect as run, useLayoutEffect } from 'react'",
    'export function useA() {',
    '  useEffect(() => {})',
    '  React.useLayoutEffect(() => {})',
    '}',
    'const B: Hook = () => {',
    '  useInsertionEffect(() => {})',
    '}'
  ].join('\n')
  const { uses, aliases } = effectUsesIn('src/renderer/a.ts', code)
  expect(uses.map((u) => `${u.owner} ${u.hook} ${u.line}`)).toEqual([
    'useA useEffect 3',
    'useA useLayoutEffect 4',
    'B useInsertionEffect 7'
  ])
  expect(aliases).toEqual([1])
})

test('react-effects: allows one listed effect per function and rejects the rest', () => {
  const use = (owner: string, line: number) => ({ file: 'src/renderer/a.ts', owner, hook: 'useEffect' as const, line })
  const listed = ['src/renderer/a.ts useA useEffect subscription reads server events']
  expect(effectViolations([use('useA', 3)], listed)).toEqual([])
  expect(effectViolations([use('useA', 3), use('useA', 4)], listed)).toEqual([
    'src/renderer/a.ts:4: useA may call one effect hook once'
  ])
  expect(effectViolations([use('useB', 3)], listed).length).toBe(2)
  expect(effectViolations([], ['src/renderer/a.ts useA useEffect subscription']).length).toBe(1)
  expect(effectViolations([], ['src/renderer/a.ts useA useEffect load reads']).length).toBe(1)
  expect(effectViolations([], listed)).toEqual(['guards/react-effects.txt: src/renderer/a.ts useA no longer exists'])
  expect(effectViolations([], ['src/renderer/a.ts useA useEffect guess because']).length).toBe(1)
  expect(effectViolations([], ['src/renderer/a.ts useA useEffect layout scroll']).length).toBe(1)
  expect(effectViolations([], ['src/renderer/a.ts useA useEffect vendored shadcn']).length).toBe(1)
})
