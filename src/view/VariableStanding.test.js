import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import {
  STANDING, STANDING_WORDS, variableStanding, standingWords, standingsOf, openVariableCount, variablesToDecideWords,
} from './VariableStanding.js'

test('variableStanding: the four standings, read through isSettled (ADR-193 D1)', () => {
  assert.equal(variableStanding(null), STANDING.NO_CONFLICT)
  assert.equal(variableStanding({ inConflict: false, resolution: null }), STANDING.NO_CONFLICT)
  assert.equal(variableStanding({ inConflict: true, resolution: 'unresolved' }), STANDING.IN_CONFLICT)
  assert.equal(variableStanding({ inConflict: true, resolution: 'proposed' }), STANDING.AWAITING_APPROVAL)
  assert.equal(variableStanding({ inConflict: true, resolution: 'resolved' }), STANDING.RESOLVED)
  // An undeclared reading throws rather than falling into "in conflict".
  assert.throws(() => variableStanding({ inConflict: true, resolution: 'maybe' }), /undeclared resolution/)
})

test('every standing has words, and an undeclared one throws (原則 #31)', () => {
  assert.deepEqual(Object.keys(STANDING_WORDS).sort(), Object.values(STANDING).sort())
  for (const k of Object.values(STANDING)) {
    const w = standingWords(k)
    assert.ok(w.mark && w.word && w.tone && typeof w.open === 'boolean', k)
  }
  assert.throws(() => standingWords('settled-ish'), /undeclared standing/)
})

test('openVariableCount counts what is still to decide — the Matrix badge and the Document tab read it (ADR-193 D2)', () => {
  const standings = standingsOf({
    v_a: { inConflict: true,  resolution: 'unresolved' },
    v_b: { inConflict: true,  resolution: 'proposed' },
    v_c: { inConflict: true,  resolution: 'resolved' },
    v_d: { inConflict: false, resolution: null },
  })
  assert.deepEqual(standings, {
    v_a: STANDING.IN_CONFLICT, v_b: STANDING.AWAITING_APPROVAL, v_c: STANDING.RESOLVED, v_d: STANDING.NO_CONFLICT,
  })
  assert.equal(openVariableCount(standings), 2)
  assert.equal(openVariableCount({}), 0)
  assert.deepEqual([0, 1, 2].map(variablesToDecideWords), ['no variable to decide', '1 variable to decide', '2 variables to decide'])
})

// 書く瞬間に問う場所 (#19 Q3): 変数の立ち位置を言う 3 枚のパネルは、この表から語を引く。
// 1 枚が自前の語 ("awaiting approval" 等) を書き戻すと、パネルごとに別の言い方へ戻る (#483)。
test('the Document tab, Properties and the Matrix read the standing words from this table', () => {
  const src = (rel) => readFileSync(fileURLToPath(new URL(`../${rel}`, import.meta.url)), 'utf8')
    .replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/.*$/gm, '').replace(/\{\/\*[\s\S]*?\*\/\}/g, '')
  for (const rel of [
    'components/Outliner/Outliner.jsx',
    'components/NPanel/NPanelVariable.jsx',
    'components/ContextDemo/ConflictMatrix.jsx',
  ]) {
    const code = src(rel)
    assert.match(code, /from '\.\.\/\.\.\/view\/VariableStanding\.js'/, `${rel} must import VariableStanding`)
    for (const w of Object.values(STANDING_WORDS)) {
      assert.ok(!code.includes(`'${w.word}'`) && !code.includes(`>${w.word}<`) && !code.includes(` ${w.word} `),
        `${rel} writes "${w.word}" by hand — read it from STANDING_WORDS`)
    }
    assert.doesNotMatch(code, /resolved by /, `${rel} writes its own "resolved by" — use the standing words`)
  }
})
