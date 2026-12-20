import { test } from 'node:test'
import assert from 'node:assert/strict'
import { SELECTION_KIND } from '../domain/selection.js'
import { propertiesTabSubject, PROPERTIES_TAB_KINDS } from './PropertiesTab.js'
import { glossary, TERM } from './Glossary.js'

const items = [{ id: 'a', name: 'Cube' }, { id: 'b', name: 'Pallet' }]

test('the closed tab names what is selected, in the Outliner\u2019s words', () => {
  assert.equal(propertiesTabSubject({ selection: { kind: SELECTION_KIND.EMPTY, members: [] } }), null)
  assert.equal(propertiesTabSubject({ selection: { kind: SELECTION_KIND.ENTITIES, members: ['a'] }, outlinerItems: items }), 'Cube')
  assert.equal(propertiesTabSubject({ selection: { kind: SELECTION_KIND.ENTITIES, members: ['a', 'b'] }, outlinerItems: items }), '2 objects')
  assert.equal(propertiesTabSubject({ selection: { kind: SELECTION_KIND.VARIABLES, members: ['d_ref'] } }), 'd_ref')
  assert.equal(propertiesTabSubject({
    selection: { kind: SELECTION_KIND.RELATIONS, members: ['pallet'] },
    relations: [{ objectRef: 'pallet', objectLabel: 'Pallet' }],
  }), 'Grasp: Pallet')
})

test('every selection kind has a subject row; an undeclared kind throws (\u539f\u5247 #31)', () => {
  // The population is the SELECTION_KIND enum, not the rows that happen to exist.
  assert.deepEqual([...PROPERTIES_TAB_KINDS].sort(), Object.values(SELECTION_KIND).sort())
  assert.throws(() => propertiesTabSubject({ selection: { kind: 'zones', members: ['z'] } }), /undeclared selection kind/)
})

test('the panel has one name on screen: the glossary\u2019s', () => {
  assert.equal(glossary(TERM.PROPERTIES_PANEL).label, 'Properties')
})
