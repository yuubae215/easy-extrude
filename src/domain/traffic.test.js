import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import Ajv2020 from 'ajv/dist/2020.js'
import { compileLayout } from '../layout/LayoutCompiler.js'
import { decompileLayout } from '../layout/LayoutDecompiler.js'
import { validateLayoutDsl } from '../layout/LayoutValidator.js'
import { setLineFields, setEntityPose } from '../context/DocBuilder.js'
import { floorStrips, normalizeTraffic, routeTrafficOf, trafficIssues, withTrafficField, TRAFFIC_KINDS } from './traffic.js'

const schemaOf = p => JSON.parse(readFileSync(new URL(`../../schema/${p}`, import.meta.url), 'utf8'))
const line = (more = {}) => ({ ref: 'aisle', type: 'AnnotatedLine', name: 'aisle', placeType: 'Route',
  traffic: { kind: 'people', width: 800 }, vertices: [{ x: 0, y: 0, z: 0 }, { x: 1000, y: 0, z: 0 }], ...more })
const layout = l => ({ version: 'layout/1.1', strategy: 'manual', entities: [l], constraints: [] })

test('the strips cover every point within half a width of the line, bends included', () => {
  const points = [{ x: 0, y: 0 }, { x: 1000, y: 0 }, { x: 1000, y: 0 }, { x: 1400, y: 900 }, { x: 200, y: 700 }]
  const strips = floorStrips(points, 600)
  assert.equal(strips.length, 3, 'a repeated point adds no strip')
  const inside = (x, y) => strips.some(s => Math.abs((x - s.x) * s.along.x + (y - s.y) * s.along.y) <= s.halfLength + 1e-9
    && Math.abs((y - s.y) * s.along.x - (x - s.x) * s.along.y) <= s.halfWidth + 1e-9)
  for (let i = 1; i < points.length; i++) for (let t = 0; t <= 1; t += 0.05) for (let a = 0; a < 6.3; a += 0.1) {
    const x = points[i - 1].x + t * (points[i].x - points[i - 1].x) + 300 * Math.cos(a)
    const y = points[i - 1].y + t * (points[i].y - points[i - 1].y) + 300 * Math.sin(a)
    assert.ok(inside(x, y), `${i} ${t} ${a}`)
  }
})

test('what is not said stays not said', () => {
  assert.equal(routeTrafficOf({ placeType: 'Route' }).use, 'unsaid')
  assert.equal(routeTrafficOf({ placeType: 'Boundary', traffic: { kind: 'people' } }), null)
  assert.equal(normalizeTraffic({ kind: null }), null)
  assert.deepEqual(withTrafficField({ kind: 'people' }, 'width', 800), { kind: 'people', width: 800 })
  assert.deepEqual(withTrafficField({ kind: 'people', width: 800 }, 'kind', null), { width: 800 })
  for (const bad of [{ kind: 'cars' }, { width: 0 }, { height: 1 }, 'people']) assert.equal(trafficIssues(bad).length, 1, JSON.stringify(bad))
})

test('it survives layout → scene → layout, and only a line may say it', () => {
  const scene = compileLayout(layout(line()))
  assert.deepEqual(scene.objects[0].traffic, { kind: 'people', width: 800 })
  const { dsl } = decompileLayout(scene)
  assert.deepEqual(dsl.entities[0].traffic, { kind: 'people', width: 800 })
  const ok = new Ajv2020({ allErrors: true, strict: false }).compile(schemaOf('layout-1.1.schema.json'))
  assert.equal(ok(dsl), true, JSON.stringify(ok.errors))
  assert.equal(validateLayoutDsl(dsl).valid, true)
  assert.equal(validateLayoutDsl(layout(line({ type: 'AnnotatedRegion' }))).valid, false)
  assert.equal(validateLayoutDsl(layout(line({ traffic: { kind: 'cars' } }))).valid, false)
  for (const f of ['layout-1.1', 'context-0.7', 'scene-1.5']) {
    const found = []
    JSON.stringify(schemaOf(`${f}.schema.json`), (k, v) => { if (k === 'traffic') found.push(v.properties.kind.enum); return v })
    assert.deepEqual(found, [[...TRAFFIC_KINDS]], f)
  }
})

test('the document takes a line\'s traffic, its type and its new place', () => {
  const doc = { specification: { layout: layout(line()) } }
  const at = d => d.specification.layout.entities[0]
  assert.deepEqual(at(setLineFields(doc, 'aisle', { traffic: { kind: 'things' } })).traffic, { kind: 'things' })
  const off = at(setLineFields(doc, 'aisle', { traffic: null, placeType: 'Boundary' }))
  assert.deepEqual(['traffic' in off, off.placeType], [false, 'Boundary'])
  assert.deepEqual(at(setEntityPose(doc, 'aisle', { vertices: [{ x: 5, y: 6, z: 0 }, { x: 7, y: 8, z: 0 }] })).vertices[1], { x: 7, y: 8, z: 0 })
  assert.equal(at(doc).placeType, 'Route')
})
