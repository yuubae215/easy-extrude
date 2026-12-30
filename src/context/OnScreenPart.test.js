/**
 * The requirements file keeps what is only on the screen, beside the document (ADR-243).
 *
 * What this does not see: whether the screen draws it again — `e2e/requirements-file-screen.spec.js`.
 */
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { ContextService } from '../service/ContextService.js'
import { createBlankDoc } from './DocBuilder.js'
import { isModelFile, onScreenPart, splitFile, withOnScreen } from './OnScreenPart.js'
import { packed } from './PackedShape.js'

const VC = { camera: null, renderer: null, container: null }
const factory = () => JSON.parse(readFileSync(new URL('../../examples/factory_context.json', import.meta.url), 'utf8'))
const line = { type: 'MeasureLine', id: 'm1', name: 'Reach', p1: { x: 0, y: 0, z: 0 }, p2: { x: 9, y: 0, z: 0 },
  measures: { kind: 'distance', from: { objectId: 'solid_workbench', type: 'vertex', index: 0 }, to: null } }
const shape = { type: 'ImportedMesh', id: 'mesh1', name: 'Bracket', positions: 'AACAPwAAAEAAAEBA', normals: null, indices: null, offset: { x: 1, y: 2, z: 3 } }

/** A scene that holds what is put into it, and says it back. */
function memoryScene() {
  let held = { objects: [], links: [] }
  const model = { objects: new Map() }
  return {
    scene: model,
    async importFromJson(scene, _vc, { preserve } = {}) {
      const kept = held.objects.filter(o => preserve?.has(o.id))
      held = { ...scene, objects: [...kept, ...scene.objects] }
      model.objects = new Map(held.objects.map(o => [o.id, o]))
      return { imported: scene.objects.length, skipped: 0 }
    },
    add(dto) { held.objects.push(dto); model.objects.set(dto.id, dto) },
    link(dto) { held.links = [...(held.links ?? []), dto] },
    getLinks: () => held.links ?? [],
    restoreLinks: links => { held.links = [...(held.links ?? []), ...links] },
    snapshotJson: () => structuredClone(held),
  }
}

test('saved and opened again: the document as it was, and beside it the measurement and the shape', async () => {
  const scene = memoryScene(), svc = new ContextService(/** @type {any} */ (scene))
  await svc.loadContext(factory(), VC)
  assert.strictEqual(svc.getFile(), svc.getDoc(), 'nothing is only on the screen: the file is the document')
  scene.add(line); scene.add(shape)
  scene.link({ type: 'SpatialLink', id: 'l1', sourceId: 'mesh1', targetId: 'solid_workbench', jointType: null, semanticType: 'references', properties: {} })
  const file = JSON.parse(JSON.stringify(svc.getFile()))
  assert.deepEqual(file.onScreen.objects, [line, packed(shape)], 'the shape is packed (ADR-244)')
  assert.deepEqual(file.onScreen.links.map(l => l.id), ['l1'], 'not the links the document draws')
  assert.equal('onScreen' in svc.getDoc(), false)

  const other = memoryScene(), again = new ContextService(/** @type {any} */ (other))
  let told = null
  again.on('contextLoaded', p => { told = p })
  await again.loadContext(file, VC)
  assert.deepEqual([again.getDoc(), told.onScreen, again.idsOnlyOnScreen()], [svc.getDoc(), true, ['m1', 'mesh1']])
  assert.deepEqual(JSON.parse(JSON.stringify(again.getFile())), file, 'saving it again says the same')

  // Drawing the document anew leaves them where they are.
  await again.applyContextDoc(again.getDoc(), VC, { regenerate: true })
  assert.deepEqual(again.idsOnlyOnScreen(), ['m1', 'mesh1'])
})

test('an empty project with only a shape on the screen is saved and opened', async () => {
  const scene = memoryScene(), svc = new ContextService(/** @type {any} */ (scene))
  await svc.adoptDoc(createBlankDoc('Empty'), VC)
  scene.add(shape)
  const again = new ContextService(/** @type {any} */ (memoryScene()))
  await again.loadContext(svc.getFile(), VC)
  assert.deepEqual([again.getDoc(), again.getCompiled(), again.idsOnlyOnScreen()], [svc.getDoc(), null, ['mesh1']])
})

test('without requirements the screen alone is saved, and opened with no document (ADR-244 D3)', async () => {
  const scene = memoryScene(), svc = new ContextService(/** @type {any} */ (scene))
  assert.equal(svc.getFile(), null, 'nothing is there to save')
  scene.add(shape)
  const file = JSON.parse(JSON.stringify(svc.getFile()))
  assert.deepEqual(Object.keys(file), ['version', 'onScreen'])
  const again = new ContextService(/** @type {any} */ (memoryScene()))
  let told = null
  again.on('contextLoaded', p => { told = p })
  await again.loadContext(file, VC)
  assert.deepEqual([again.loaded, told.doc, told.onScreen, again.idsOnlyOnScreen()], [false, null, true, ['mesh1']])
  assert.deepEqual(JSON.parse(JSON.stringify(again.getFile())), file)
  assert.deepEqual([isModelFile(file), isModelFile({ version: '1.5', objects: [] }), isModelFile(factory())], [false, true, false])
})

test('a part that cannot be read is refused before anything is opened, and says which part', async () => {
  const scene = memoryScene(), svc = new ContextService(/** @type {any} */ (scene))
  await svc.loadContext(factory(), VC)
  const held = svc.getDoc()
  await assert.rejects(svc.loadContext({ ...factory(), onScreen: { version: '9.9', objects: [] } }, VC), /"onScreen" of the file cannot be read: Unsupported version/)
  assert.strictEqual(svc.getDoc(), held)
  const doc = factory()
  assert.strictEqual(splitFile(doc).doc, doc)
})

test('where the document and the part name one thing, the document stands; a link to nothing is left out', () => {
  const drawn = { version: '1.5', objects: [{ type: 'Solid', id: 'a', name: 'of the document' }], links: [{ id: 'l0', sourceId: 'a', targetId: 'a' }] }
  const link = (id, targetId) => ({ id, sourceId: 'a', targetId })
  const { scene, ids } = withOnScreen(drawn, { version: '1.5', objects: [{ type: 'Solid', id: 'a', name: 'old' }, shape], links: [link('l0', 'a'), link('l1', 'mesh1'), link('l2', 'gone')] })
  assert.deepEqual([scene.objects.map(o => o.name), scene.links.map(l => l.id), [...ids]], [['of the document', 'Bracket'], ['l0', 'l1'], ['mesh1']])
})

test('a relation nobody has claimed goes with the thing that is only on the screen', () => {
  const u = (subject, of) => ({ subject, of, cell: '_:above', was: 'above' })
  const part = onScreenPart({ objects: [shape], unclaimedRelations: [u('mesh1', 'a'), u('a', 'b')] }, { ids: ['mesh1'], docLinkIds: [] })
  assert.deepEqual(part.unclaimedRelations, [u('mesh1', 'a')])
  assert.equal(onScreenPart({ objects: [] }, { ids: [], docLinkIds: [] }), null)
})
