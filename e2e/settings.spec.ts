import { expect, goTo, pick, test } from './fixture.ts'

test('choosing Korean in settings translates the app and survives a reload', async ({ page }) => {
  await goTo(page, 'Settings')
  await pick(page, 'Language', '한국어')
  await expect(page.locator('[data-page="targets"]')).toHaveText('대상')
  await expect(page.locator('html')).toHaveAttribute('lang', 'ko')
  await page.reload()
  await expect(page.locator('[data-page="settings"]')).toHaveText('설정')
  await page.locator('[data-page="settings"]').click()
  await pick(page, '언어', 'English')
  await expect(page.locator('[data-page="targets"]')).toHaveText('Targets')
})
