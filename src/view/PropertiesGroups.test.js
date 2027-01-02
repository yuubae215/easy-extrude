import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  PROPERTIES_GROUP, PROPERTIES_GROUPS, PROPERTIES_BODY_TYPES, propertiesGroup, defaultGroupsOpen,
  parseGroupsOpen, serializeGroupsOpen, withGroupToggled, groupsFor,
  GROUP_OF_HOME, groupOfDeclaration, groupRowsFor, declarationsAttention,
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

test('物とフレームは 4 群すべて、ほかの本体は常設の 2 群 (検査・関係) — 何も選んでいなくても', () => {
  assert.deepEqual(groupsFor('generic'), ['shape', 'checks', 'relations', 'declarations'])
  assert.deepEqual(groupsFor('frame'), groupsFor('generic'), 'ロボットも物と同じ順に読む (ADR-203 D1)')
  for (const t of PROPERTIES_BODY_TYPES.filter(t => t !== 'generic' && t !== 'frame')) {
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
  for (const d of ['robotModel', 'transfers', 'hand', 'camera']) assert.equal(groupOfDeclaration(d), 'declarations', d)
  assert.equal(groupOfDeclaration('graspFeature'), null, '把持の関係の欄は群の外 (本体) に在る')
  assert.throws(() => groupOfDeclaration('misc'), /no owner row/)
})

test('閉じた見出しは、選んだフレームの中身を言う。宣言を持てないフレームに宣言の群は無い (原則 #11)', () => {
  const says = (data) => Object.fromEntries(groupRowsFor({ type: 'frame', robotRole: null, locked: false, ...data }).map(r => [r.id, r.contents]))
  assert.match(says({ robotRole: 'base' }).declarations, /arm model/)
  assert.equal(says({ robotRole: 'tcp' }).declarations, 'hand')
  assert.equal(says({}).declarations, 'vision camera · place to look at · place to put down')
  assert.match(says({}).relations, /^parent/)
  assert.equal('declarations' in says({ locked: true }), false)
  assert.equal('declarations' in says({ locked: true, robotRole: 'base' }), true, 'ロボットの宣言は固定でも在る')
  assert.equal('declarations' in says({ robotRole: 'flange' }), false, 'フランジに言うことは無い (ADR-275)')
  assert.deepEqual(groupRowsFor(null).map(r => r.id), ['checks', 'relations'])
  assert.deepEqual(groupRowsFor({ type: 'generic' }).map(r => r.contents), PROPERTIES_GROUPS.map(g => g.contents))
})

test('畳んだ宣言の中に直す所があれば、見出しが言う — 別のロボットの分は言わない', () => {
  const base = { type: 'frame', robotRole: 'base', entityId: 'r1' }
  const ok = { id: 'r1', model: { state: 'declared' }, transfers: { list: [{ state: 'ok' }] } }
  assert.equal(declarationsAttention(base, { robots: [ok] }), null)
  assert.match(declarationsAttention(base, { robots: [{ ...ok, model: { state: 'undeclared' } }] }), /model not declared/)
  assert.match(declarationsAttention(base, { robots: [{ ...ok, transfers: { list: [{ state: 'broken' }] } }] }), /lost an end/)
  assert.match(declarationsAttention(base, { robots: [ok], fallbacks: ['r1'] }), /skeleton/)
  assert.equal(declarationsAttention(base, { robots: [ok, { id: 'r2', model: { state: 'undeclared' } }], fallbacks: ['r2'] }), null)
  assert.match(declarationsAttention({ type: 'frame', robotRole: 'tcp', hand: { state: 'malformed' } }), /hand/)
  assert.match(declarationsAttention({ type: 'frame', camera: { state: 'declared', sensing: { errors: ['x'] } } }), /camera/)
  assert.equal(declarationsAttention({ type: 'generic' }), null)
  assert.equal(declarationsAttention(null), null)
})
