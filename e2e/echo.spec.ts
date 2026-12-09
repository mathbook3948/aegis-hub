import { expect, goTo, test } from './fixture.ts'

test.beforeEach(({ page }) => goTo(page, 'Server'))

test('sending a message shows the server echo reply', async ({ page }) => {
  await page.getByPlaceholder('message').fill('hello e2e')
  await page.getByRole('button', { name: 'Send' }).click()
  await expect(page.getByText('server says: hello e2e')).toBeVisible()
})

test('pressing Enter in the message box also sends it', async ({ page }) => {
  await page.getByPlaceholder('message').fill('via enter')
  await page.getByPlaceholder('message').press('Enter')
  await expect(page.getByText('server says: via enter')).toBeVisible()
})
