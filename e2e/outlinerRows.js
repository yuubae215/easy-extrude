/** Open every row of the left panel — they start closed (Issue #495). A no-op when none is. */
export async function expandAll(page) {
  const closed = page.getByRole('button', { name: 'Expand', exact: true })
  while (await closed.count()) await closed.first().click()
}

/** The first robot's own row: always in sight, and pressing it selects the robot. */
export const robotRow = (page) => page.locator('[data-row-mark="robot"]').first().locator('..')
