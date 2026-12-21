import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  IFC_CLASSES, IFC_GROUPS, IFC_NAME_WORDS, IFC_EVERYDAY,
  getIFCClassEntry, getIFCClassesByGroup, ifcClassFromName, ifcQuickPicks, rememberIfcClass,
  IFC_RECENT_KEY, IFC_RECENT_MAX, parseIfcRecent, serializeIfcRecent,
} from './IFCClassRegistry.js'

test('every IFC class appears once, with its own badge colour', () => {
  const names = IFC_CLASSES.map(e => e.name)
  assert.equal(new Set(names).size, names.length, 'duplicate class name')
  const colors = IFC_CLASSES.map(e => e.color.toLowerCase())
  assert.equal(new Set(colors).size, colors.length, 'two classes share a badge colour')
})

// 原則 #31: enumerate the declared groups and count — an empty group is a
// heading over nothing, and a group nobody declared would never be shown.
test('every declared group holds at least one class, in declared order', () => {
  const grouped = getIFCClassesByGroup()
  assert.deepEqual([...grouped.keys()], IFC_GROUPS.map(g => g.id))
  for (const [id, entries] of grouped) assert.ok(entries.length > 0, `group ${id} is empty`)
  assert.equal([...grouped.values()].flat().length, IFC_CLASSES.length)
})

// ADR-186: the line's own classes open first; the building elements fold away.
test('the line equipment is offered first, unfolded; building elements are folded', () => {
  assert.equal(IFC_GROUPS[0].id, 'Line')
  assert.equal(IFC_GROUPS[0].folded, false)
  for (const id of ['Structural', 'Architectural', 'Site', 'Legacy']) {
    assert.equal(IFC_GROUPS.find(g => g.id === id).folded, true, id)
  }
  for (const cls of [...IFC_EVERYDAY, 'IfcSpatialZone', 'IfcElementAssembly']) {
    assert.equal(getIFCClassEntry(cls)?.group === 'Line' || getIFCClassEntry(cls)?.group === 'Zone', true, cls)
  }
})

test('a scene saved with the IFC2x3 Equipment class still resolves to a badge', () => {
  assert.equal(getIFCClassEntry('IfcEquipmentElement')?.group, 'Legacy')
})

test('the name decides a class from the word table, or says nothing', () => {
  assert.equal(ifcClassFromName('安全柵 北'), 'IfcRailing')
  assert.equal(ifcClassFromName('Safety Fence 2'), 'IfcRailing')
  assert.equal(ifcClassFromName('光電センサ'), 'IfcSensor')
  assert.equal(ifcClassFromName('制御盤'), 'IfcElectricDistributionBoard')
  assert.equal(ifcClassFromName('PLC盤'), 'IfcElectricDistributionBoard')
  assert.equal(ifcClassFromName('PLC'), 'IfcController')
  assert.equal(ifcClassFromName('Cube'), null)
  // A Latin word is a whole word (PR #501 review 3); a Japanese word matches inside.
  assert.equal(ifcClassFromName('parcel box'), null)
  assert.equal(ifcClassFromName('safeguard plate'), null)
  assert.equal(ifcClassFromName('turntable'), null)
  assert.equal(ifcClassFromName('tool cabinet'), null)
  assert.equal(ifcClassFromName('Cell 2'), 'IfcElementAssembly')
  assert.equal(ifcClassFromName('guard-3'), 'IfcRailing')
  assert.equal(ifcClassFromName('北側安全柵'), 'IfcRailing')
  assert.equal(ifcClassFromName(''), null)
  for (const [word, cls] of IFC_NAME_WORDS) {
    assert.equal(word, word.toLowerCase(), `word "${word}" must be lower-case (the name is lower-cased)`)
    assert.ok(getIFCClassEntry(cls), cls)
  }
})

test('quick picks: suggestion first, then recent, then everyday — unique, not the current, at most 4', () => {
  assert.deepEqual(ifcQuickPicks({ current: null, name: 'Cube' }).map(p => p.name), IFC_EVERYDAY)
  const p = ifcQuickPicks({ current: 'IfcSensor', name: '制御盤', recent: ['IfcSpatialZone', 'IfcElectricDistributionBoard'] })
  assert.deepEqual(p.map(x => x.name), ['IfcElectricDistributionBoard', 'IfcSpatialZone', 'IfcRailing'])
  assert.deepEqual(p.map(x => x.suggested), [true, false, false])
  assert.ok(ifcQuickPicks({ current: null, recent: ['IfcBeam', 'IfcSlab', 'IfcWall', 'IfcRoof', 'IfcDoor'] }).length <= 4)
  assert.deepEqual(ifcQuickPicks({ current: null, recent: ['IfcNotAClass'] }).map(x => x.name), IFC_EVERYDAY)
})

test('remembering a class moves it to the front, once, within the cap', () => {
  assert.deepEqual(rememberIfcClass(['a', 'b', 'c'], 'b'), ['b', 'a', 'c'])
  assert.deepEqual(rememberIfcClass(['a'], null), ['a'])
  assert.equal(rememberIfcClass(['1', '2', '3', '4', '5', '6'], '7').length, 6)
})

test('the recently used classes survive a reload on this device (ADR-186 D5, DEF-096)', () => {
  assert.equal(IFC_RECENT_KEY, 'ee_ifc_recent')
  const recent = ['IfcSensor', 'IfcRailing']
  assert.deepEqual(parseIfcRecent(serializeIfcRecent(recent)), recent, 'round trip keeps the order')
  // Remembering then reading back is the same list.
  const after = rememberIfcClass(recent, 'IfcElectricDistributionBoard')
  assert.deepEqual(parseIfcRecent(serializeIfcRecent(after)), after)
})

test('a stored list is read tolerantly — nothing stale or broken reaches the chips', () => {
  for (const raw of [null, '', 'not json', '{"a":1}', '"IfcSensor"', '42', 'null']) {
    assert.deepEqual(parseIfcRecent(raw), [], `raw=${raw}`)
  }
  // Unknown names (a class removed from the registry), non-strings and repeats are dropped.
  assert.deepEqual(parseIfcRecent(JSON.stringify(['IfcNotAClass', 7, 'IfcSensor', 'IfcSensor', 'IfcRailing'])),
    ['IfcSensor', 'IfcRailing'])
  // Never more than the cap, keeping the most recent.
  const many = IFC_CLASSES.slice(0, IFC_RECENT_MAX + 3).map(e => e.name)
  assert.deepEqual(parseIfcRecent(JSON.stringify(many)), many.slice(0, IFC_RECENT_MAX))
})
