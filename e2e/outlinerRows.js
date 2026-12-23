/** Open every row of the left panel — they start closed (Issue #495). A no-op when none is. */
export async function expandAll(page) {
  const closed = page.getByRole('button', { name: 'Expand', exact: true })
  while (await closed.count()) await closed.first().click()
}

/** Select the first robot by its own row — it may sit inside what it is fixed to. */
export async function selectRobotRow(page) {
  await expandAll(page)
  await page.locator('[data-row-mark="robot"]').first().locator('..').click()
}
