import { expect } from '@playwright/test'

/** Shared steps of the measuring specs (ADR-213). */

export const label = (page, text) => page.locator('body > div').filter({ hasText: text })

export async function boot(page) {
  await page.addInitScript(() => { try { localStorage.setItem('ee_home', 'skip') } catch { /* storage denied */ } })
  await page.goto('./')
  await expect(page.locator('#canvas-container canvas')).toBeVisible()
  await expect.poll(() => page.evaluate(() => !!window.__easyExtrude)).toBe(true)
  await viewStill(page)
}

/** The camera glides in at first: waits until a fixed point stays put. */
export async function viewStill(page) {
  const at = () => page.evaluate(() => window.__easyExtrude.worldToScreen(0, 0, 0))
  let last = await at()
  await expect.poll(async () => { const was = last; last = await at(); return Math.hypot(last.x - was.x, last.y - was.y) }).toBeLessThan(0.1)
}

/** Where the view is seen from. */
export const eye = (page) => page.evaluate(() => { const { x, y, z } = window.__easyExtrude.cameraState().position; return [x, y, z] })

/** The view is seen from where it was: the orbit controls work the place out anew on every frame, so its last digits differ. */
export async function expectEyeAt(page, before, why) {
  const now = await eye(page)
  expect(Math.hypot(...now.map((v, i) => v - before[i])), why).toBeLessThan(0.001)
}

/** Press an object's row in the left panel. */
export const pressRow = (page, name) =>
  page.locator('[data-row-name]').filter({ hasText: new RegExp(`^${name}$`) }).click()

export const cube = (page) => page.evaluate(() => window.__easyExtrude.placementState().find(o => o.name === 'Cube').footprint)
export const toScreen = (page, ...p) => page.evaluate((p) => window.__easyExtrude.worldToScreen(...p), p)

export async function exported(page) {
  await page.getByRole('button', { name: /^Export/ }).click()
  const [download] = await Promise.all([page.waitForEvent('download'), page.getByText(/^Scene (as|to) JSON/).first().click()])
  const chunks = []
  for await (const c of await download.createReadStream()) chunks.push(c)
  return JSON.parse(Buffer.concat(chunks).toString('utf8'))
}

export async function opened(page, scene) {
  const said = page.getByText(/^Imported \d+ objects/)
  await expect(said).toHaveCount(0)   // the word about the file before this one
  const chooser = page.waitForEvent('filechooser')
  await page.getByRole('button', { name: /^Import/ }).click()
  await page.getByText(/^Scene from JSON/).first().click()
  await (await chooser).setFiles({ name: 'mine.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(scene)) })
  await page.getByRole('button', { name: /Clear/ }).click()
  await expect(said).toBeVisible()
}

/** Select the Cube in the left panel and move it along Y with the keyboard. */
export async function moveCube(page, mm) {
  const { y } = await cube(page)
  await pressRow(page, 'Cube')
  await page.keyboard.press('g')
  await page.keyboard.press('y')
  for (const key of String(mm)) await page.keyboard.press(key)
  await page.keyboard.press('Enter')
  await expect.poll(async () => Math.round((await cube(page)).y - y)).toBe(mm)
}

/** The Cube, and a "Step" beside it whose top is 35 mm higher and 150 mm further along Y. */
export async function withStep(page) {
  const scene = await exported(page)
  const cubeDto = scene.objects.find(o => o.name === 'Cube')
  const step = structuredClone(cubeDto)
  step.id = 'step'
  step.name = 'Step'
  for (const v of step.vertices) { v.y += 150; v.z += 35 }
  return { ...scene, objects: [cubeDto, step] }
}

/** The numbers written on the legs of the way along the axes, for example `{ x: 'X 100', y: 'Y 100' }`. */
export const legNumbers = (page) => page.evaluate(() => Object.fromEntries(
  [...document.querySelectorAll('[data-testid^="measure-leg-"]')].filter(el => el.style.display !== 'none').map(el => [el.dataset.testid.at(-1), el.textContent])))
