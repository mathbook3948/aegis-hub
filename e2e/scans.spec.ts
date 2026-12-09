import { addTarget, expect, goTo, pick, test } from './fixture.ts'

test.beforeEach(({ page }) => goTo(page, 'Model'))

async function chooseProvider(page: Parameters<typeof pick>[0], name: string) {
  await pick(page, 'Provider', name)
  await expect(page.getByRole('combobox', { name: 'Provider' })).toHaveText(name)
}

test('the model page names providers and saves a current model by default', async ({ page }) => {
  await expect(page.getByRole('combobox', { name: 'Provider' })).toHaveText('Anthropic')
  await chooseProvider(page, 'OpenAI')
  await expect(page.getByRole('combobox', { name: 'Model' })).toHaveText('GPT-5.5')
  await page.getByRole('button', { name: 'Save', exact: true }).click()
  await expect(page.getByRole('status')).toHaveText('Saved. Scans use OpenAI GPT-5.5.')
})

test('an OpenAI-compatible provider takes a base URL and a model name', async ({ page }) => {
  await chooseProvider(page, 'OpenAI-compatible')
  const save = page.getByRole('button', { name: 'Save', exact: true })
  await expect(save).toBeDisabled()
  await page.getByLabel('Base URL').fill('http://127.0.0.1:11434/v1/')
  await page.getByLabel('Model name').fill('qwen2.5-coder')
  await save.click()
  await expect(page.getByRole('status')).toHaveText('Saved. Scans use OpenAI-compatible qwen2.5-coder.')
  await expect(page.getByLabel('Base URL')).toHaveValue('http://127.0.0.1:11434/v1')
})

test('starting a scan without an API key explains what is missing', async ({ page }) => {
  await chooseProvider(page, 'Cerebras')
  await page.getByRole('button', { name: 'Save', exact: true }).click()
  await expect(page.getByText('No key saved yet.')).toBeVisible()
  await goTo(page, 'Targets')
  await addTarget(page, 'https://app.example.com/')
  await page.getByRole('button', { name: 'Start scan for https://app.example.com/' }).click()
  await expect(page.getByText(/no API key for cerebras/i)).toBeVisible()
})

test('an API key is saved encrypted, shown only by its last characters, and can be deleted', async ({ page }) => {
  await chooseProvider(page, 'Cerebras')
  await page.getByLabel('API key').fill('csk-e2e-secret')
  await page.getByRole('button', { name: 'Save', exact: true }).click()
  await expect(page.getByRole('status')).toHaveText(/^Saved\./)
  await expect(page.getByLabel('API key')).toHaveValue('')
  await expect(page.getByLabel('API key')).toHaveAttribute('placeholder', /ending in cret/)
  await expect(page.locator('body')).not.toContainText('csk-e2e-secret')
  await page.getByRole('button', { name: 'Delete key' }).click()
  await expect(page.getByText('No key saved yet.')).toBeVisible()
})

test('the findings page says when there are no findings', async ({ page }) => {
  await goTo(page, 'Findings')
  await expect(page.getByText('No findings yet.')).toBeVisible()
})
