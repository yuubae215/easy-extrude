import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  PROPERTIES_GROUP, PROPERTIES_GROUPS, PROPERTIES_BODY_TYPES, propertiesGroup, defaultGroupsOpen,
  parseGroupsOpen, serializeGroupsOpen, withGroupToggled, groupsFor,
  GROUP_OF_HOME, groupOfDeclaration,
} from './PropertiesGroups.js'
import { DECLARATION_HOME, DECLARATION_OWNERS } from './DeclarationOwnership.js'

test('4 つの群は、形と位置 → 検査 → 関係 → 宣言の順。形と検査だけが最初から開く (#496)', () => {
  assert.deepEqual(PROPERTIES_GROUPS.map(g => g.id), ['shape', 'checks', 'relations', 'declarations'])
  assert.deepEqual(defaultGroupsOpen(), { shape: true, checks: true, relations: false, declarations: false })
  for (const g of PROPERTIES_GROUPS) assert.ok(g.contents.length > 0, `${g.id}: 閉じた見出しは中身を言う`)
})

test('畳んだ状態の読み書き: 未知の群と真偽値でない値は捨て、欠けた群は既定', () => {
  assert.deepEqual(parseGroupsOpen(null), defaultGroupsOpen())
  assert.deepEqual(parseGroupsOpen('not json'), defaultGroupsOpen())
  assert.deepEqual(parseGroupsOpen('{"checks":false,"ghost":true,"relations":"yes"}'),
    { shape: true, checks: false, relations: false, declarations: false })
  const toggled = withGroupToggled(defaultGroupsOpen(), PROPERTIES_GROUP.DECLARATIONS)
  assert.equal(toggled.declarations, true)
  assert.deepEqual(parseGroupsOpen(serializeGroupsOpen(toggled)), toggled, '書いたものがそのまま読める')
})

test('未宣言の群・本体の種は throw する (原則 #31)', () => {
  assert.throws(() => propertiesGroup('misc'), /undeclared group/)
  assert.throws(() => withGroupToggled(defaultGroupsOpen(), 'misc'), /undeclared group/)
  assert.throws(() => groupsFor('rename'), /undeclared body type/)
})

test('物は 4 群すべて、ほかの本体は常設の 2 群 (検査・関係) — 何も選んでいなくても', () => {
  assert.deepEqual(groupsFor('generic'), ['shape', 'checks', 'relations', 'declarations'])
  for (const t of PROPERTIES_BODY_TYPES.filter(t => t !== 'generic')) {
    assert.deepEqual(groupsFor(t === 'none' ? null : t), ['checks', 'relations'], t)
  }
})

// 母集団は書き手から導く: setNPanelData に渡る type がすべて表に在る (足した種が群を持たずに素通りしない)。
test('setNPanelData が書く本体の種は、すべて GROUPS_BY_BODY に在る', async () => {
  const { readFileSync } = await import('node:fs')
  const src = readFileSync(new URL('./UIViewBridge.js', import.meta.url), 'utf8')
  const written = [...src.matchAll(/setNPanelData\(\{\s*(?:\n\s*)?type:\s*'(\w+)'/g)].map(m => m[1])
  assert.ok(written.length >= 5, `書き手が見つかる (${written.join(', ')})`)
  for (const t of written) assert.ok(PROPERTIES_BODY_TYPES.includes(t), `${t} に群の行が無い`)
})

// 宣言へ着くリンクは、欄を畳んでいる群を開く (原則 #34)。母集団は宣言の住処の表 — 住処を足して行を忘れると落ちる。
test('宣言の住処はすべて、欄がどの群に畳まれるかの行を持つ', () => {
  assert.deepEqual(Object.keys(GROUP_OF_HOME).sort(), Object.values(DECLARATION_HOME).sort())
  for (const row of DECLARATION_OWNERS) for (const d of row.declarations) {
    const group = groupOfDeclaration(d)
    assert.ok(group === null || propertiesGroup(group), d)
  }
  assert.equal(groupOfDeclaration('mass'), 'declarations')
  assert.equal(groupOfDeclaration('hand'), null, '手先の欄は群の外 (本体) に在る')
  assert.throws(() => groupOfDeclaration('misc'), /no owner row/)
})
