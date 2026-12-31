import { test } from 'node:test'
import assert from 'node:assert/strict'
import { carriedByZones } from './zoneCarry.js'

const zone = (id) => ({ id, isZone: true }), body = (id, more = {}) => ({ id, isZone: false, ...more })
const contains = (sourceId, targetId) => ({ sourceId, targetId, jointType: null, semanticType: 'contains' })
const fixed = (sourceId, targetId) => ({ sourceId, targetId, jointType: 'fixed', semanticType: 'fastened' })
const on = (subject, of) => ({ subject, of })
const carried = (p) => [...carriedByZones({ links: [], resting: [], ...p })].sort()

test('a zone takes its members and all that stands on them; what is only near it stays', () => {
  const objects = [zone('z'), body('bench'), body('tray'), body('part'), body('other'), body('lamp')]
  const world = { objects, links: [contains('z', 'bench')], resting: [on('tray', 'bench'), on('part', 'tray'), on('lamp', 'other')] }
  assert.deepEqual(carried({ ...world, movedIds: ['z'] }), ['bench', 'part', 'tray'])
  assert.deepEqual(carried({ ...world, movedIds: ['bench'] }), [], 'a member moved by itself carries nothing')
  assert.deepEqual(carried({ ...world, movedIds: ['z', 'bench'] }), ['part', 'tray'], 'what is moved already is not said again')
  assert.deepEqual(carried({ objects, movedIds: ['z'] }), [], 'no members')
})

test('what a joint, a mount or a frame places is brought by its holder, and what stands on it goes along', () => {
  const objects = [zone('z'), body('bench'), body('bench_top', { parentId: 'bench' }), body('box'), body('box_o', { parentId: 'box' }),
    body('cup'), body('placed', { placedOn: 'bench_top' }), body('pin'), body('base'), body('tcp', { parentId: 'base' })]
  assert.deepEqual(carried({
    objects, movedIds: ['z'],
    links: [contains('z', 'bench'), fixed('box_o', 'bench_top'), { sourceId: 'pin', targetId: 'bench_top', jointType: 'fixed', semanticType: 'mounts' }, fixed('base', 'bench_top')],
    resting: [on('cup', 'box'), on('base', 'bench')],
  }), ['bench', 'cup'])
})

test('a member fixed to something outside the zone stays with it', () => {
  const objects = [zone('z'), body('arm'), body('wall'), body('cup')]
  assert.deepEqual(carried({ objects, movedIds: ['z'], links: [contains('z', 'arm'), fixed('arm', 'wall')], resting: [on('cup', 'arm')] }), [])
})

test('a zone in a zone goes with its own members; naming a part of a thing pulls nothing; a circle ends', () => {
  const objects = [zone('a'), zone('b'), body('x'), body('y'), body('y_f', { parentId: 'y' })]
  assert.deepEqual(carried({ objects, movedIds: ['a'], links: [contains('a', 'b'), contains('b', 'a'), contains('b', 'x'), contains('b', 'y_f')] }), ['b', 'x'])
  const note = [body('n'), body('x')]
  assert.deepEqual(carried({ objects: note, movedIds: ['n'], links: [contains('n', 'x')] }), [], 'a Region that is no zone is a note')
})

test('a moved thing that was said to carry takes what stands on it, and not the rest of its zone (S6)', () => {
  const objects = [zone('z'), body('bench', { carries: true }), body('tray'), body('part'), body('shelf')]
  const world = { objects, links: [contains('z', 'bench'), contains('z', 'shelf')], resting: [on('tray', 'bench'), on('part', 'tray')] }
  assert.deepEqual(carried({ ...world, movedIds: ['bench'] }), ['part', 'tray'])
})
