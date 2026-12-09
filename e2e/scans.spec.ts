import { expect, goTo, test } from './fixture.ts'

test('the findings page says when there are no findings', async ({ page }) => {
  await goTo(page, 'Findings')
  await expect(page.getByText('No findings yet.')).toBeVisible()
})
