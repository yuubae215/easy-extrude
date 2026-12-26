import { test, expect } from '@playwright/test'

/** What was measured is in the scene file, and still follows after it is opened again (ADR-213, #555). */

const label = (page, text) => page.locator('body > div').filter({ hasText: text })

async function boot(page) {
  await page.addInitScript(() => { try { localStorage.setItem('ee_home', 'skip') } catch { /* storage denied */ } })
  await page.goto('./')
  await expect(page.locator('#canvas-container canvas')).toBeVisible()
  await expect.poll(() => page.evaluate(() => !!window.__easyExtrude)).toBe(true)
  // The camera glides in at first: wait until a fixed point stays put.
  const at = () => page.evaluate(() => window.__easyExtrude.worldToScreen(0, 0, 0))
  let last = await at()
  await expect.poll(async () => { const was = last; last = await at(); return Math.hypot(last.x - was.x, last.y - was.y) }).toBeLessThan(0.1)
}

/** Press an object's row in the left panel. */
const pressRow = (page, name) =>
  page.locator('[data-row-name]').filter({ hasText: new RegExp(`^${name}$`) }).click()

const cube = (page) => page.evaluate(() => window.__easyExtrude.placementState().find(o => o.name === 'Cube').footprint)
const toScreen = (page, ...p) => page.evaluate((p) => window.__easyExtrude.worldToScreen(...p), p)

async function exported(page) {
  await page.getByRole('button', { name: /^Export/ }).click()
  const [download] = await Promise.all([page.waitForEvent('download'), page.getByText(/^Scene (as|to) JSON/).first().click()])
  const chunks = []
  for await (const c of await download.createReadStream()) chunks.push(c)
  return JSON.parse(Buffer.concat(chunks).toString('utf8'))
}

async function opened(page, scene) {
  const chooser = page.waitForEvent('filechooser')
  await page.getByRole('button', { name: /^Import/ }).click()
  await page.getByText(/^Scene from JSON/).first().click()
  await (await chooser).setFiles({ name: 'mine.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(scene)) })
  await page.getByRole('button', { name: /Clear/ }).click()
  await expect(page.getByText(/^Imported \d+ objects/)).toBeVisible()
}

/** Select the Cube in the left panel and move it along Y with the keyboard. */
async function moveCube(page, mm) {
  const { y } = await cube(page)
  await pressRow(page, 'Cube')
  await page.keyboard.press('g')
  await page.keyboard.press('y')
  for (const key of String(mm)) await page.keyboard.press(key)
  await page.keyboard.press('Enter')
  await expect.poll(async () => Math.round((await cube(page)).y - y)).toBe(mm)
}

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
  // √(200² + 100²), and, while the line is selected, how far along each axis.
  await expect(label(page, /^223\.\d+ mm\s*X 0(\.\d+)? · Y (200|199\.\d+|200\.\d+) · Z 100$/)).toBeVisible()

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
