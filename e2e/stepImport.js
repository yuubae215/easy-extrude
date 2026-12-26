import { expect } from '@playwright/test'
import { fileURLToPath } from 'node:url'
import { store } from './uiStore.js'

export const stepFile = name => fileURLToPath(new URL(`../fixtures/step/${name}`, import.meta.url))

export const bar = (page, phase = '') => page.locator(phase ? `[data-step-import="${phase}"]` : '[data-step-import]')

/** Press Import STEP in the open Add menu and hand over a file. `press`: 'click' or 'tap'. */
export async function pickStep(page, file, press = 'click') {
  const chooser = page.waitForEvent('filechooser')
  await page.getByText('Import STEP', { exact: true })[press]()
  await (await chooser).setFiles(file)
}

export const names = page => store(page, 'return s.outlinerItems.filter(i => i.type === "imported" || i.type === "cuboid").map(i => i.name)')

/** The box around an imported shape, as the scene file says it. */
export function expectBox(scene, name, { min, max }) {
  const shape = scene.objects.find(o => o.type === 'ImportedMesh' && o.name === name)
  expect(shape, `${name} is in the file`).toBeTruthy()
  const ends = [shape.boundingBox.min, shape.boundingBox.max].map(({ x, y, z }) => [x, y, z].map(v => Math.round(v * 100) / 100 + 0))
  expect(ends).toEqual([min, max])
}
