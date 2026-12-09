import { addTarget, expect, goTo, pick, test } from './fixture.ts'

test.beforeEach(({ page }) => goTo(page, 'Model'))

test('the model page lists providers and their models', async ({ page }) => {
  await expect(page.getByRole('combobox', { name: 'Provider' })).toHaveText('anthropic')
  await pick(page, 'Provider', 'openai')
  await expect(page.getByRole('combobox', { name: 'Provider' })).toHaveText('openai')
  await expect(page.getByRole('combobox', { name: 'Model' })).not.toBeEmpty()
  await page.getByRole('button', { name: 'Save', exact: true }).click()
  await expect(page.getByText(/^Using openai /)).toBeVisible()
})

test('starting a scan without an API key explains what is missing', async ({ page }) => {
  await pick(page, 'Provider', 'cerebras')
  await expect(page.getByRole('combobox', { name: 'Provider' })).toHaveText('cerebras')
  await page.getByRole('button', { name: 'Save', exact: true }).click()
  await expect(page.getByText('No API key for cerebras.', { exact: false })).toBeVisible()
  await goTo(page, 'Targets')
  await addTarget(page, 'https://app.example.com/')
  await page.getByRole('button', { name: 'Start scan for https://app.example.com/' }).click()
  await expect(page.getByText(/no API key for cerebras/)).toBeVisible()
})

test('an API key is saved encrypted, never shown, and can be removed', async ({ page }) => {
  await pick(page, 'Provider', 'cerebras')
  await expect(page.getByRole('combobox', { name: 'Provider' })).toHaveText('cerebras')
  await page.getByLabel('API key').fill('csk-e2e-secret')
  await page.getByRole('button', { name: 'Save key' }).click()
  await expect(page.getByText('API key for cerebras is saved encrypted on this computer.')).toBeVisible()
  await expect(page.getByLabel('API key')).toHaveValue('')
  await expect(page.locator('body')).not.toContainText('csk-e2e-secret')
  await page.getByRole('button', { name: 'Remove key' }).click()
  await expect(page.getByText('No API key for cerebras.', { exact: false })).toBeVisible()
})

test('the findings page says when there are no findings', async ({ page }) => {
  await goTo(page, 'Findings')
  await expect(page.getByText('No findings yet.')).toBeVisible()
})
