import { expect, test } from './fixture.ts'

test('the model card lists providers and their models', async ({ page }) => {
  await expect(page.getByLabel('Provider')).toHaveValue('anthropic')
  await page.getByLabel('Provider').selectOption('openai')
  await expect(page.getByLabel('Model').locator('option').first()).toBeAttached()
  await page.getByRole('button', { name: 'Save', exact: true }).click()
  await expect(page.getByText(/^Using openai /)).toBeVisible()
})

test('starting a scan without an API key explains what is missing', async ({ page }) => {
  await page.getByLabel('Provider').selectOption('cerebras')
  await page.getByRole('button', { name: 'Save', exact: true }).click()
  await expect(page.getByText('No API key for cerebras.', { exact: false })).toBeVisible()
  await page.getByLabel('Target', { exact: true }).fill('https://app.example.com/')
  await page.getByLabel('I own this host or am authorized to test it').check()
  await page.getByRole('button', { name: 'Add' }).click()
  await page.getByRole('button', { name: 'Start scan' }).click()
  await expect(page.getByText(/no API key for cerebras/)).toBeVisible()
})

test('an API key is saved encrypted, never shown, and can be removed', async ({ page }) => {
  await page.getByLabel('Provider').selectOption('cerebras')
  await page.getByLabel('API key').fill('csk-e2e-secret')
  await page.getByRole('button', { name: 'Save key' }).click()
  await expect(page.getByText('API key for cerebras is saved encrypted on this computer.')).toBeVisible()
  await expect(page.getByLabel('API key')).toHaveValue('')
  await expect(page.locator('body')).not.toContainText('csk-e2e-secret')
  await page.getByRole('button', { name: 'Remove key' }).click()
  await expect(page.getByText('No API key for cerebras.', { exact: false })).toBeVisible()
})

test('the findings card says when there are no findings', async ({ page }) => {
  await expect(page.getByRole('heading', { name: 'Findings' })).toBeVisible()
  await expect(page.getByText('No findings yet.')).toBeVisible()
})
