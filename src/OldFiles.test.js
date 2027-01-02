/**
 * Files written by older versions of the app still open, and say what they said.
 *
 * The files are what the code of that time wrote (`fixtures/old-files/README.md`). A version
 * the app says it reads and has no file for fails here, so raising the version brings one along.
 *
 * What this does not see: whether the screen shows them — `e2e/old-files.spec.js`.
 */
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync, readdirSync } from 'node:fs'
import Ajv2020 from 'ajv/dist/2020.js'
import { CONTEXT_DSL_VERSION, SUPPORTED_VERSIONS as CONTEXT_VERSIONS } from './context/ContextDslSchema.js'
import { validateContext } from './context/ContextValidator.js'
import { compileContext } from './context/ContextCompiler.js'
import { isEndUser } from './context/ActorStance.js'
import { unknownFields } from './context/UnknownFields.js'
import { compileLayout } from './layout/LayoutCompiler.js'
import { SCENE_JSON_VERSION } from './layout/LayoutDslSchema.js'
import { openedDoc } from './layout/OpenedLayout.js'
import { SUPPORTED_VERSIONS as SCENE_VERSIONS, parseImportJson } from './service/SceneImporter.js'

const at = path => new URL(`../${path}`, import.meta.url)
const read = path => readFileSync(at(path), 'utf8')
const old = readdirSync(at('fixtures/old-files/')).filter(f => f.endsWith('.json'))
  .map(f => ({ f, text: read(`fixtures/old-files/${f}`) })).map(o => ({ ...o, file: JSON.parse(o.text) }))
const scenes = old.filter(o => o.f.startsWith('scene-')), docs = old.filter(o => o.f.startsWith('context-'))
const conforms = new Ajv2020({ allErrors: true, strict: false }).compile(JSON.parse(read('schema/context-0.8.schema.json')))

test('every older version the app says it reads has a file of that version', () => {
  const examples = readdirSync(at('examples/')).filter(f => f.endsWith('.json')).map(f => JSON.parse(read(`examples/${f}`)).version)
  const have = new Set([...old.map(o => o.file.version), ...examples])
  const older = [...SCENE_VERSIONS, ...CONTEXT_VERSIONS].filter(v => v !== SCENE_JSON_VERSION && v !== CONTEXT_DSL_VERSION)
  assert.deepEqual(older.filter(v => !have.has(v)), [], 'write one with the last commit of that version — fixtures/old-files/README.md')
})

for (const { f, text, file } of scenes) {
  test(`${f}: every thing and every link is read, and a retired word is kept as a relation nobody claimed`, () => {
    const scene = parseImportJson(text)
    assert.deepEqual(scene.objects, file.objects)
    assert.equal(scene.unread, 0)
    const said = (file.links ?? []).length + (file.unclaimedRelations ?? []).length
    assert.equal(scene.links.length + scene.unclaimedRelations.length, said)
    assert.ok(scene.links.every(l => !['above', 'adjacent'].includes(l.semanticType ?? l.linkType)))
  })
}

for (const { f, file } of docs) {
  test(`${f}: opens, draws, and holds no name this version does not know`, () => {
    const doc = openedDoc(file), placed = doc.specification.layout.entities
    assert.notDeepEqual(doc.specification.layout, file.specification.layout, 'its layout says a retired word, or has a robot with no flange')
    // ADR-275: one flange under each base, and the hand on it where it was.
    for (const base of placed.filter(e => e.robotRole === 'base')) {
      const [flange, ...more] = placed.filter(e => e.robotRole === 'flange' && e.parentRef === base.ref)
      assert.deepEqual(more, [])
      const tcp = placed.find(e => e.robotRole === 'tcp' && e.parentRef === flange.ref), before = file.specification.layout.entities.find(e => e.ref === tcp.ref)
      assert.deepEqual([tcp.position, 'mountedOn' in tcp], [before.position, false])
    }
    assert.deepEqual(validateContext(doc).errors, [])
    assert.deepEqual(unknownFields(doc), [])
    // The published definition knows no formula in a size, so it is asked with the values in.
    const { layoutDsl } = compileContext(doc)
    assert.equal(conforms({ ...doc, specification: { ...doc.specification, layout: layoutDsl } }), true, JSON.stringify(conforms.errors))
    const scene = compileLayout(layoutDsl)
    const names = scene.objects.map(o => o.name)
    for (const e of file.specification.layout.entities) assert.ok(names.includes(e.name ?? e.ref), e.ref)
    const line = doc.actors.find(a => a.ref === 'line')   // up to 0.6 the standing was a role's word
    if (line) assert.equal(isEndUser(line), true, 'who stands as an end user is still one')
    else assert.deepEqual(doc.actors, file.actors)
    assert.deepEqual([doc.requirements, doc.proposals], [file.requirements, file.proposals])
  })
}
