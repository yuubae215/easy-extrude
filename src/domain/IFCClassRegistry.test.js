import { test } from 'node:test'
import assert from 'node:assert/strict'
import { IFC_CLASSES, getIFCClassEntry, getIFCClassesByGroup } from './IFCClassRegistry.js'

test('every IFC class appears once, with its own badge colour', () => {
  const names = IFC_CLASSES.map(e => e.name)
  assert.equal(new Set(names).size, names.length, 'duplicate class name')
  const colors = IFC_CLASSES.map(e => e.color.toLowerCase())
  assert.equal(new Set(colors).size, colors.length, 'two classes share a badge colour')
})

// A line models only the equipment around its automation in detail; the
// neighbouring process steps stay as context. These two classes are how they
// are classified — a zone for the step's footprint, an assembly for a station.
test('the classes for neighbouring process steps are offered', () => {
  assert.equal(getIFCClassEntry('IfcSpatialZone')?.group, 'Site')
  assert.equal(getIFCClassEntry('IfcElementAssembly')?.group, 'Equipment')
  const grouped = [...getIFCClassesByGroup().values()].flat()
  assert.equal(grouped.length, IFC_CLASSES.length)
})
