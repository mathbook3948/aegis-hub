/// <reference lib="dom" />

import { createServer, type Server } from 'node:http'
import type { AddressInfo } from 'node:net'
import type { Page } from '@playwright/test'
import { addTarget, expect, goTo, type PageName, test } from './fixture.ts'

let site: Server
let origin: string

test.beforeAll(async () => {
  site = createServer((_req, res) => res.end('ok'))
  await new Promise<void>((resolve) => site.listen(0, '127.0.0.1', resolve))
  origin = `http://127.0.0.1:${(site.address() as AddressInfo).port}/`
})

test.afterAll(() => new Promise<void>((resolve) => site.close(() => resolve())))

const interactive = [
  'button',
  'a[href]',
  'summary',
  'select',
  '[role="button"]',
  '[role="tab"]',
  '[role="checkbox"]',
  '[role="switch"]',
  '[role="radio"]',
  '[role="option"]',
  '[role="menuitem"]',
  '[role="checkbox"] + label'
].join(', ')

function clickablesWithoutPointer(page: Page) {
  return page.evaluate((selector) => {
    const hasClickHandler = (el: Element) => {
      const key = Object.keys(el).find((k) => k.startsWith('__reactProps$'))
      return (
        key !== undefined &&
        typeof (el as unknown as Record<string, { onClick?: unknown }>)[key]?.onClick === 'function'
      )
    }
    const describe = (el: Element) =>
      `<${el.tagName.toLowerCase()}> ${el.getAttribute('aria-label') ?? el.textContent?.trim().slice(0, 40) ?? ''}`
    return [...document.querySelectorAll('body *')]
      .filter((el) => el.matches(selector) || (hasClickHandler(el) && el.querySelector(selector) === null))
      .filter((el) => !el.matches(':disabled, [aria-disabled="true"], [data-disabled]'))
      .filter((el) => el.getClientRects().length > 0)
      .filter((el) => {
        const style = getComputedStyle(el)
        return style.pointerEvents !== 'none' && ['auto', 'default', 'text'].includes(style.cursor)
      })
      .map(describe)
  }, interactive)
}

async function expectPointers(page: Page) {
  expect(await clickablesWithoutPointer(page)).toEqual([])
}

test('every enabled clickable element shows a pointer cursor', async ({ page }) => {
  test.setTimeout(60_000)
  const pages: PageName[] = ['Dashboard', 'Findings', 'Model', 'Settings']
  for (const name of pages) {
    await goTo(page, name)
    await expectPointers(page)
  }

  await page.getByRole('combobox', { name: 'Language' }).click()
  await expect(page.getByRole('option').first()).toBeVisible()
  await expectPointers(page)
  await page.keyboard.press('Escape')

  await goTo(page, 'Targets')
  await page.getByRole('button', { name: 'Add target' }).click()
  await expectPointers(page)
  await page.keyboard.press('Escape')

  await addTarget(page, origin)
  await expectPointers(page)

  await page.getByRole('row', { name: `Open ${origin}` }).click()
  for (const tab of await page.getByRole('tab').all()) {
    await tab.click()
    await expectPointers(page)
  }
})
