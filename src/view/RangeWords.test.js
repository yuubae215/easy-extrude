import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readdirSync, readFileSync, statSync } from 'node:fs'
import { join, relative } from 'node:path'
import { fileURLToPath } from 'node:url'
import { rangeWords, gapWords, negotiabilityWord, NEGOTIABILITY_TERM, unitOfVariable, decisionWords } from './RangeWords.js'
import { VALID_NEGOTIABILITY } from '../context/ContextDslSchema.js'

test('rangeWords: 半開区間を言葉と単位で (#496)', () => {
  assert.equal(rangeWords([600, 1200], 'mm'), '600–1200 mm (1200 excluded)')
  assert.equal(rangeWords([600, 1200]), '600–1200 (1200 excluded)', '単位の無い変数は単位を付けない')
  assert.equal(rangeWords([600, null], 'mm'), '600 mm or more')
  assert.equal(rangeWords([-Infinity, 50], 'kg'), 'under 50 kg')
  assert.equal(rangeWords({ x: [0, 500], y: [100, 300] }), 'x: 0–500 mm (500 excluded) · y: 100–300 mm (300 excluded)',
    '領域の軸は世界の軸なので既定は mm')
})

test('gapWords: 衝突の隙間 [hi, lo] を「離れている距離」で', () => {
  assert.equal(gapWords([600, 800], 'mm'), '200 mm apart (600–800 mm)')
  assert.equal(gapWords([600, 600], 'mm'), 'touch at 600 mm but do not overlap', '半開区間は接しても重ならない')
  assert.equal(gapWords({ x: [500, 650] }), 'x: 150 mm apart (500–650 mm)')
  // A negative or non-finite gap is not "touching" — it throws (PR #515 review).
  assert.throws(() => gapWords([800, 600], 'mm'), /hi ≤ lo/)
  assert.throws(() => gapWords([600, NaN], 'mm'), /hi ≤ lo/)
  assert.throws(() => gapWords({ x: [null, 600] }), /hi ≤ lo/)
})

test('negotiabilityWord: スキーマのすべての値に画面の語がある — 未宣言は throw (原則 #31)', () => {
  assert.deepEqual(Object.keys(NEGOTIABILITY_TERM).sort(), [...VALID_NEGOTIABILITY].sort())
  assert.equal(negotiabilityWord('must'), 'firm')
  assert.equal(negotiabilityWord('should'), 'flexible')
  assert.equal(negotiabilityWord(null), null)
  assert.throws(() => negotiabilityWord('could'), /undeclared negotiability/)
})

test('unitOfVariable: 宣言された単位だけを返す', () => {
  const vars = [{ ref: 'v_x', unit: 'mm' }, { ref: 'v_n' }]
  assert.equal(unitOfVariable(vars, 'v_x'), 'mm')
  assert.equal(unitOfVariable(vars, 'v_n'), undefined)
  assert.equal(unitOfVariable(null, 'v_x'), undefined)
})

// 書く瞬間に問う場所 (#19 Q3): 半開区間の括弧をそのまま画面へ出す template を
// src/components/** に書くと落ちる。言葉にするのは RangeWords だけ。
test('src/components/** は半開区間を [lo, hi) の記法で画面に出さない — RangeWords を通す', () => {
  const root = fileURLToPath(new URL('../components', import.meta.url))
  const walk = (dir) => readdirSync(dir).flatMap(n => {
    const p = join(dir, n)
    return statSync(p).isDirectory() ? walk(p) : (/\.jsx?$/.test(n) && !/\.test\./.test(n) ? [p] : [])
  })
  const HALF_OPEN = /`[^`]*\[\$\{[^}]+\}, \$\{[^}]+\}\)[^`]*`/
  const hits = walk(root).flatMap(p => readFileSync(p, 'utf8').split('\n')
    .map((line, i) => HALF_OPEN.test(line) ? `${relative(root, p)}:${i + 1}: ${line.trim()}` : null)
    .filter(Boolean))
  assert.deepEqual(hits, [])
})

test('a Decision reads as variable = value with its unit, for one variable, a region and a joint one (#483)', () => {
  const vars = [{ ref: 'v_standoff', unit: 'mm' }, { ref: 'v_ratio' }]
  assert.equal(decisionWords({ resolves: 'conflict_v_standoff', nominal: 400 }, vars), 'v_standoff = 400 mm')
  assert.equal(decisionWords({ resolves: 'conflict_v_foot', nominal: { x: 1250, y: 0 } }, vars), 'v_foot = x 1250 · y 0 mm')
  assert.equal(decisionWords({ resolves: ['v_standoff', 'v_ratio'], nominals: { v_standoff: 400, v_ratio: 2 } }, vars), 'v_standoff = 400 mm, v_ratio = 2')
  assert.equal(decisionWords({ resolves: 'prop_1' }, vars), '')
})
