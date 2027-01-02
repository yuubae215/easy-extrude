import { readFileSync } from 'node:fs'
import { test, expect } from '@playwright/test'
import { boot, exported, opened } from './measuring.js'

/**
 * A file an older version wrote opens in the app and shows what it holds, and a file
 * that is not read whole says so.
 *
 * What this does not see: a person's own old files. These were made for the test, by the
 * code of their time (`fixtures/old-files/README.md`).
 */
const old = name => JSON.parse(readFileSync(new URL(`../fixtures/old-files/${name}`, import.meta.url), 'utf8'))

for (const name of ['scene-1.0', 'scene-1.1', 'scene-1.2', 'scene-1.3', 'scene-1.4', 'scene-1.5-first']) {
  test(`${name}: the boxes, the shape, the measurement and the frame are where they were`, async ({ page }) => {
    await boot(page)
    const file = old(`${name}.json`)
    await opened(page, file)
    // The exporter of 1.0 wrote no shape for an imported mesh: said, not passed over.
    const shapeless = name === 'scene-1.0'
    await expect(page.getByText(/^Imported \d+ objects/)).toHaveText(shapeless ? /\(1 skipped\)$/ : /objects$/)
    const now = await exported(page)
    const of = (scene, kind) => scene.objects.filter(o => o.type === kind)
    for (const kind of ['Solid', 'ImportedMesh']) {
      if (kind === 'ImportedMesh' && shapeless) continue
      const place = scene => of(scene, kind).map(o => [o.name, o.boundingBox])
      expect(place(now)).toEqual(place(file))
    }
    expect(of(now, 'MeasureLine').map(o => [o.name, o.distance])).toEqual([['Reach', 50]])
    expect(of(now, 'CoordinateFrame').find(o => o.name === 'Grip').translation).toEqual({ x: 0, y: 0, z: 60 })
    expect([...now.links, ...(now.unclaimedRelations ?? [])].filter(l => l.semanticType !== 'fastened').length)
      .toBeGreaterThanOrEqual((file.links ?? []).length + (file.unclaimedRelations ?? []).length)
  })
}

test('scene-1.5: a robot from before the flange gets one, and everything stands where it stood (ADR-275)', async ({ page }) => {
  await boot(page)
  const file = old('scene-1.5.json')
  await opened(page, file)
  const now = await exported(page), frames = now.objects.filter(o => o.type === 'CoordinateFrame')
  const [base, flange, tcp] = ['base', 'flange', 'tcp'].map(role => frames.find(o => o.robotRole === role))
  const camera = frames.find(o => o.camera), was = id => file.objects.find(o => o.id === id)
  expect([flange.parentId, tcp.parentId, camera.parentId]).toEqual([base.id, flange.id, tcp.id])
  expect([tcp, camera].map(f => f.translation)).toEqual([tcp, camera].map(f => was(f.id).translation))
  expect(now.objects).toHaveLength(file.objects.length + 1)
  await expect(page.getByText(/from an older file/)).toHaveCount(0)
})

async function openProject(page, name, file) {
  const chooser = page.waitForEvent('filechooser')
  await page.getByRole('button', { name: /^Open/ }).click()
  await page.getByText('Open project', { exact: true }).click()
  await (await chooser).setFiles({ name, mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(file)) })
}
const names = page => page.evaluate(() => window.__easyExtrude.placementState().map(o => o.name))

for (const version of ['0.5', '0.6', '0.7']) {
  test(`context-${version}: the project opens and everything in it is drawn, with nothing to say`, async ({ page }) => {
    await boot(page)
    const file = old(`context-${version}.ctx.json`)
    await openProject(page, 'old.ctx.json', file)
    const solids = file.specification.layout.entities.filter(e => e.type === 'Solid').map(e => e.name)
    await expect.poll(() => names(page)).toEqual(expect.arrayContaining(solids))
    await expect(page.getByText(/not all of it was read/)).toHaveCount(0)
  })
}

test('a misspelt name and a thing of an unknown kind are told when the project is opened', async ({ page }) => {
  await boot(page)
  const file = old('context-0.6.ctx.json')
  file.requirements[0].wieght = 2
  file.onScreen = { version: '1.5', links: [], objects: [{ type: 'Torus', id: 't', name: 'Ring' }] }
  await openProject(page, 'typo.ctx.json', file)
  await expect(page.getByText(/not all of it was read — names this version does not know: requirements\.r_near\.wieght; 1 thing that could not be shown/)).toBeVisible()
})
