import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import occtimportjs from 'occt-import-js'
import { stepFile, stepText } from './stepFile.js'
import { takenIn } from './stepOriginal.js'

const occt = await occtimportjs({ print: () => {}, printErr: () => {} })
const read = text => occt.ReadStepFile(Uint8Array.from(text, c => c.charCodeAt(0)), { linearUnit: 'millimeter' })
const fixture = unit => readFileSync(new URL(`../../fixtures/step/bracket-${unit}.step`, import.meta.url), 'latin1')
const TURNED = { x: 0, y: 0, z: Math.SQRT1_2, w: Math.SQRT1_2 }, FLAT = { x: 0, y: 0, z: 0, w: 1 }

const boundsOf = mesh => {
  const p = mesh.attributes.position.array, ends = [0, 1, 2].map(k => p.filter((_, i) => i % 3 === k))
  return [ends.map(a => Math.min(...a)), ends.map(a => Math.max(...a))]
}
const near = (got, want) => got.flat().forEach((v, i) => assert.ok(Math.abs(v - want.flat()[i]) < 1e-3, `${JSON.stringify(got)} is not ${JSON.stringify(want)}`))
const assembly = result => result.root.children[0]

test('somebody else\'s file, in whatever unit, stands where its thing stands, with the faces it was drawn with', () => {
  const things = ['mm', 'inch', 'm'].map((unit, i) => ({ name: `Bracket ${unit}`, position: [1000 * i, 7, 100], rotation: TURNED, original: fixture(unit) }))
  const { text, left } = stepFile('Cell', things)
  assert.deepEqual(left, [])
  const back = read(text)
  assert.equal(back.success, true)
  assert.deepEqual(assembly(back).children.map(c => c.name), things.map(t => t.name))
  back.meshes.forEach((mesh, i) => {
    near(boundsOf(mesh), [[1000 * i - 40, 7, 100], [1000 * i, 67, 130]])
    assert.equal(mesh.brep_faces.length, read(fixture('mm')).meshes[0].brep_faces.length)
  })
})

test('an assembly taken in stays an assembly; a file two things share is written once', () => {
  const inner = stepFile('Inner', [
    { name: 'a', position: [0, 0, 0], rotation: FLAT, original: fixture('inch') },
    { name: 'b', position: [100, 0, 0], rotation: FLAT, original: fixture('mm') },
  ]).text
  const { text } = stepFile('Outer', ['One', 'Two'].map((name, i) => ({ name, position: [0, 0, 500 * i], rotation: FLAT, original: inner })))
  const back = read(text)
  assert.equal(back.meshes.length, 4)
  near(boundsOf(back.meshes[3]), [[100, 0, 500], [160, 40, 530]])
  assert.equal(text.match(/MANIFOLD_SOLID_BREP/g).length, 2)
})

test('brackets, semicolons and numbers inside a string or a comment are not read as structure', () => {
  const tricky = fixture('mm').replace("#3 = SHAPE", "/* #3 = NEXT_ASSEMBLY_USAGE_OCCURRENCE('','','',#5,#5,$); */\n#3 = SHAPE")
    .replace("PRODUCT_DEFINITION_SHAPE('','',#5)", "PRODUCT_DEFINITION_SHAPE('it''s (#5; ''ENDSEC;''','\xb0',#5)")
  const { text, left } = stepFile('Cell', [{ name: 'x', position: [0, 0, 0], rotation: FLAT, original: tricky }])
  assert.deepEqual(left, [])
  assert.equal(read(text).meshes.length, 1)
  assert.ok(text.includes("it''s (#5; ''ENDSEC;''") && text.includes('\xb0'), 'its words are as they were')
})

test('every number an entity names is there, and none is used twice', () => {
  const { text } = stepFile('Cell', [
    { name: 'one', position: [0, 0, 0], rotation: FLAT, original: fixture('m') },
    { name: 'rod', position: [0, 0, 0], rotation: FLAT, bodies: [{ name: 'rod', center: [0, 0, 5], axis: [0, 0, 1], across: [1, 0, 0], radius: 2, length: 10 }] },
  ])
  const bare = text.replace(/'[^']*'/g, '')
  const made = [...bare.matchAll(/^#(\d+)\s*=/gm)].map(m => m[1])
  assert.equal(new Set(made).size, made.length)
  const known = new Set(made)
  for (const m of bare.matchAll(/#(\d+)/g)) assert.ok(known.has(m[1]), `#${m[1]} is named and not there`)
})

test('a file that names no part is said to be left out, in the header too', () => {
  const bare = fixture('mm').replace(/#3 = SHAPE_DEFINITION_REPRESENTATION\(#4,#10\);/, '')
  assert.equal(takenIn(bare, 0), null)
  const { text, left } = stepFile('Cell', [{ name: 'x', position: [0, 0, 0], rotation: FLAT, original: bare }])
  assert.deepEqual(left, ['x'])
  assert.match(text, /FILE_DESCRIPTION\(\('Cell','Left out: "x": its STEP file names no part'\)/)
})

test('names in any script are written the way STEP asks', () => {
  assert.equal(stepText("作業台 A's \\"), "'\\X2\\4F5C696D53F0\\X0\\ A''s \\\\'")
  const { text } = stepFile('配置', [{ name: '作業台', position: [0, 0, 0], rotation: FLAT, original: fixture('mm') }])
  assert.equal(assembly(read(text)).children[0].name, '作業台')
})
