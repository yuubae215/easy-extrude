import { test, expect } from '@playwright/test'
import { openPropertiesGroups } from './propertiesGroups.js'
import { store } from './uiStore.js'
import { seeFromOverhead, placeOnPart, pick, places, verdicts } from './lookPlaces.js'

/**
 * Only a part of the workpiece has to be seen (ADR-208): a place on its surface, how big
 * it is, and the camera asked about that instead of the whole part. Phone half:
 * `look-places-phone.spec.js`.
 */
test('a place on the part is asked of the camera, moves, and goes away — twice', async ({ page }) => {
  // Two rounds of real 3D work: about 30 s on a desk, 52 s on CI's machines, so the
  // usual 60 s ran out on a slow one with every step still passing.
  test.setTimeout(120_000)
  await openPropertiesGroups(page)
  const part = await seeFromOverhead(page)
  await page.locator('[data-properties-tab]').click()

  for (const round of [1, 2]) {
    // The camera does not see the whole part. A mark on it is enough.
    await pick(page, part)
    const about = page.locator('[data-look-places]')
    await placeOnPart(page)
    await expect.poll(() => places(page)).toEqual(['Place 1'])
    // Its own panel: it says what it waits for, and nothing was filled in.
    const panel = page.locator('[data-declaration="lookArea"]')
    await expect(panel).toBeInViewport()
    await expect(panel).toContainText('Say how big')
    const row = page.locator('[data-sensing-row="camera_sees:overhead_camera"]')
    await row.getByRole('button', { name: 'Can “overhead_camera” see it?' }).click()
    await expect(row.locator('[data-sensing-verdict]')).toHaveText('cannot tell yet')

    await page.getByLabel('size along X').fill('30')
    await page.getByLabel('size along X').press('Enter')
    await page.getByLabel('size along Y').fill('30')
    await page.getByLabel('size along Y').press('Enter')
    await row.getByLabel(/pixels needed/).fill('40')
    await row.getByLabel(/pixels needed/).press('Enter')
    await expect(row.locator('[data-sensing-verdict]')).toHaveText('yes')

    // Moved to where the camera does not look, and turned to face away: the answer follows, and undo brings it back.
    const verdict = row.locator('[data-sensing-verdict]')
    await store(page, 's.callbacks.onNPanelFramePositionChange("x", 900)')
    await expect(verdict).toHaveText('no')
    await store(page, 's.callbacks.onUndoClick()')
    await expect(verdict).toHaveText('yes')
    await store(page, 's.callbacks.onNPanelFrameRotationChange("x", 180)')
    await expect(row).toContainText('turned away from the camera')
    await store(page, 's.callbacks.onUndoClick()')
    await expect(verdict).toHaveText('yes')

    // The part lists it with its answer.
    await pick(page, part)
    await expect(about).toContainText('yes')
    await about.locator('[data-look-place]').click()
    await expect(panel).toBeVisible()

    if (round === 1) {
      const before = await verdicts(page)
      await store(page, 's.callbacks.outlinerOnDelete(s.outlinerItems.find(i => i.name === "Place 1").id)')
      await expect.poll(() => places(page)).toEqual([])
      expect(await verdicts(page)).toHaveLength(before.length - 1)
      await page.locator('#canvas-container canvas').focus().catch(() => {})
      await page.keyboard.press('Control+z')
      await expect.poll(() => verdicts(page)).toEqual(before)
      await store(page, 's.callbacks.outlinerOnDelete(s.outlinerItems.find(i => i.name === "Place 1").id)')
      await expect.poll(() => places(page)).toEqual([])
    }
  }
})
