import { test, expect } from '@playwright/test'
import { boot, cube, exported, label, moveCube, opened, pressRow, toScreen } from './measuring.js'

/** What was measured is in the scene file, and still follows after it is opened again (ADR-213, #555). */

test('a corner that was measured is still followed after the file is opened again', async ({ page }) => {
  await boot(page)
  const { x, y } = await cube(page)
  const from = await toScreen(page, x + 50, y + 50, 100)
  const to   = await toScreen(page, x + 50, y + 250, 0)   // the ground, away from everything
  await page.mouse.move(from.x, from.y)
  await page.keyboard.press('m')
  await page.mouse.move(from.x + 1, from.y)
  await page.mouse.click(from.x, from.y)
  await page.mouse.move(to.x + 1, to.y)
  await page.mouse.click(to.x, to.y)
  await page.keyboard.press('Enter')
  await page.keyboard.press('Escape')
  await page.locator('[data-row-name]').filter({ hasText: /^Measure\./ }).click()
  // √(200² + 100²), and, while the line is selected, how far along each axis.
  await expect(label(page, /^223\.\d+ mm\s*X 0(\.\d+)? · Y (200|199\.\d+|200\.\d+) · Z 100\s*Manhattan (300|299\.\d+|300\.\d+) mm$/)).toBeVisible()

  const scene = await exported(page)
  const line = scene.objects.find(o => o.type === 'MeasureLine')
  expect(scene.version).toBe('1.5')
  expect(line.measures).toMatchObject({ kind: 'distance', from: { type: 'vertex' }, to: null })

  await opened(page, scene)
  await expect(label(page, /^223\.\d+ mm$/)).toBeVisible()
  await moveCube(page, 100)
  await expect(label(page, /^141\.\d+ mm$/)).toBeVisible()
  await moveCube(page, 100)   // again: not one move behind
  await expect(label(page, /^100(\.\d+)? mm$/)).toBeVisible()

  // A file from before 1.5 has no such words: the same distance, following nothing.
  delete line.measures
  await opened(page, { ...scene, version: '1.4' })
  await expect(label(page, /^223\.\d+ mm$/)).toBeVisible()
  await moveCube(page, 100)
  await expect(label(page, /^223\.\d+ mm$/)).toBeVisible()
})

test('a length and a gap in a file are shown, and their lines are not moved by themselves', async ({ page }) => {
  await boot(page)
  const scene = await exported(page)
  const { id } = scene.objects.find(o => o.name === 'Cube')
  const at = { x: 0, y: 0, z: 0 }
  const face = (index) => ({ objectId: id, type: 'face', index })
  scene.objects.push(
    { type: 'MeasureLine', id: 'gap', name: 'Gap', p1: at, p2: at, measures: { kind: 'faceGap', from: face(2), to: face(3) } },
    { type: 'MeasureLine', id: 'slant', name: 'Slant', p1: at, p2: at, measures: { kind: 'faceGap', from: face(2), to: face(0) } },
  )
  await opened(page, scene)
  await expect(label(page, /^100 mm$/)).toBeVisible()
  await expect(label(page, /^Not parallel \(90°\)$/)).toBeVisible()

  await pressRow(page, 'Gap')
  await page.keyboard.press('g')
  await expect(page.getByText('This line follows what it measures — move that instead')).toBeVisible()

  await pressRow(page, 'Cube')
  await page.keyboard.press('Delete')
  await expect(label(page, /^Measured face was deleted$/)).toHaveCount(2)
  await page.keyboard.press('Control+z')
  await expect(label(page, /^100 mm$/)).toBeVisible()
})
