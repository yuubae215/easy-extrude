/**
 * MotionIdentity.test.js — モーション・アイデンティティを「書く瞬間に問われる」形にする
 * (ADR-166 M2 / 憲法 Q3 / 原則 #31)
 *
 * ## なぜ数えるのか
 *
 * 方向性は `docs/motion/identity.md` の「モーション・アイデンティティ」節に 1 か所で固定した
 * (ADR-166 M2。ADR-180 で CLAUDE.md から移した)。だが節は
 * 誰も開かない散文になりうる — 演出が古びた原因は「方向が一度も決まらず、演出ごとに
 * 選ばれてきた」ことだった (ADR-166 §力学)。だから節の 5 軸のうち機械が読める部分を
 * ここで問う:
 *
 *   1. 節が在り、5 軸がすべて埋まっている (GSN `MotionIdentityIsFixedInOnePlace` の満期)
 *   2. イージング族: `EASING` は役割の名前で引く明示の曲線だけを持つ (CSS の既定キーワードを
 *      語彙に置かない — 既定の曲線は「誰も選ばなかった曲線」)
 *   3. 基盤の外で CSS の既定曲線で動く箇所の **個数が 0** (ADR-166 M4d4 で ratchet から
 *      禁止へ — M2 の 16 件を M4 が段ごとに下げ切った)。既定曲線には 2 つの形がある:
 *      キーワード (`ease` / `ease-out` …) を書く形と、**曲線を書かない**形 (`'opacity 0.15s'`
 *      — ブラウザは黙って `ease` を使う)。前者だけを数えていた ratchet は後者を見なかった
 *      (M4d4 で 3 件見つかった — 書かなかった曲線は欄を持たない、原則 #31)。M1 の census
 *      (`MotionInventoryCoverage.test.js`) が「構造的に見逃す」と宣言していた欠陥 —
 *      基盤を通らず `transition` だけで動く部品 — を、ここで数える。
 *   4. 待機のループ (時間スケール・振付パターン — ADR-166 M4d1): 見た目の値を手書きの
 *      `Math.sin` で揺らす行と、呼ばれるたびに定数を足して進むアニメの蓄積器の **個数が 0**。
 *      前者は位相・周期・reduced の境界を各自で選び直す形 (3 つの view が 3 つの周期で書き、
 *      2 つが reduced を読まず、1 つは N 枚を同位相で揺らしていた)、後者は速さがフレーム率に
 *      なる形 (掴んだリンクの破線が `+= 0.018`/呼び出し)。待機の値は `IdleMotionMath` から引く。
 *
 * ## この証拠が構造的に見逃すもの (宣言)
 *
 * 曲線の *名前* は数えるが、曲線が役割に合っているか (位置に fade を使っていないか) は
 * 見ない — それは採点表 (`docs/motion/inventory.md`) とレビューの仕事。3 は
 * `transition` / `animation` を名指す行だけを読むので、別の行に組み立てた文字列は
 * 数えない。曲線を書かない形は「時間のリテラル (`150ms` / `0.15s`) が在って曲線の語
 * (`EASING` / `cubic-bezier` / `steps(`) が無い行」として読む — 時間も変数から組み立てた
 * 行は見ない。4 は「見た目の欄への代入と `Math.sin` が同じ行に在る」形と「数値リテラルを
 * `+=` する」形だけを読む — 一度変数に入れてから代入する揺れ、整数の歩み、
 * `*Math.js` の純粋層 (そこは曲線の語彙を持つ場所なので数えない) は見ない。
 *
 * @see docs/adr/ADR-166-motion-is-renewed-to-the-current-standard-and-map-annotations-become-light-on-the-floor.md
 */

import { test } from 'node:test'
import assert from 'node:assert/strict'
import { collectSources, relPath, repoPath, readFileSync, stripComments } from './census/sources.js'
import { EASING } from './theme/tokens.js'

const SECTION_HEADING = '## モーション・アイデンティティ'
const IDENTITY_DOC = 'docs/motion/identity.md'

/**
 * The axes are NOT listed here: their population is the method that defines
 * them — `.claude/skills/animation-fx/SKILL.md` Step 1.5 ("5軸を明示的に選ぶ —
 * A / B / … 。"). A hand-written list beside it would be the place-list
 * ADR-102 removed from the vocabulary; derived, a sixth axis added to the
 * method fails here the day it is added.
 */
function axesFromSkill() {
  const skill = readFileSync(repoPath('.claude/skills/animation-fx/SKILL.md'), 'utf8')
  const m = /5軸を明示的に選ぶ —([\s\S]*?)。/.exec(skill)
  assert.ok(m, 'animation-fx Step 1.5 no longer states the axes in the form this check reads')
  return m[1].replace(/\([^)]*\)/g, '').split('/').map(a => a.trim()).filter(Boolean)
}

test('docs/motion/identity.md fixes the motion identity in one section — every axis of the method, filled, and no other', () => {
  const md = readFileSync(repoPath(IDENTITY_DOC), 'utf8')
  const at = md.indexOf(SECTION_HEADING)
  assert.ok(at >= 0, `${IDENTITY_DOC} has no "${SECTION_HEADING}" section (ADR-166 M2)`)
  assert.equal(md.indexOf(SECTION_HEADING, at + 1), -1, 'the identity lives in ONE section')
  const next = md.indexOf('\n## ', at + SECTION_HEADING.length)
  const rows = md.slice(at, next < 0 ? undefined : next).split('\n')
    .map(l => /^\| \*\*(.+?)\*\* \|(.*)$/.exec(l))
    .filter(Boolean)
    .map(([, axis, rest]) => ({ axis, decision: rest.split('|')[0].trim() }))

  const axes = axesFromSkill()
  assert.equal(axes.length, 5, `the method names ${axes.length} axes: ${axes.join(', ')}`)
  assert.deepEqual(rows.map(r => r.axis).sort(), [...axes].sort(),
    'one row per axis of the method — no axis missing, none invented')
  for (const { axis, decision } of rows) assert.ok(decision.length > 0, `axis "${axis}" is declared but empty`)
})

test('EASING carries only explicit curves, named by role — never a CSS default keyword', () => {
  for (const [role, curve] of Object.entries(EASING)) {
    assert.match(curve, /^cubic-bezier\(/,
      `EASING.${role} = '${curve}' — a CSS keyword is the browser's curve, not a chosen one`)
  }
  assert.deepEqual(Object.keys(EASING).sort(), ['exit', 'fade', 'land', 'loop', 'spring'],
    'the easing family is the five roles of the identity — add a role in docs/motion/identity.md first')
})

// The CSS default easings. `(?<![\w-])…(?![\w-])` keeps `linear-gradient`,
// `easeOutCubic` and friends out.
const CSS_KEYWORD_EASING = /(?<![\w-])(ease-in-out|ease-out|ease-in|ease|linear)(?![\w-])/g
const MOTION_PROPERTY = /\b(transition|animation)\b/

/** A time literal on a motion line: `150ms`, `0.15s`, `2s`. */
const TIME_LITERAL = /(?<![\w.])\d*\.?\d+m?s(?![\w-])/
/** A chosen curve on the same line. */
const CHOSEN_CURVE = /EASING\.|cubic-bezier\(|steps\(/

/**
 * Zero CSS default easings drive motion outside the vocabulary (ADR-166 M4d4).
 *
 * This was a ratchet from M2 (16 occurrences) down through M4c (13) and M4d3a
 * (11); M4d4 took the last 11 to 0 and turned the budget into a ban, because a
 * budget of 0 that may only fall is a ban written the long way.
 * Two shapes are the browser's curve: the keyword, and NO curve at all — a
 * `transition: 'opacity 0.15s'` runs on `ease` without saying so. The ratchet
 * counted only the first shape; M4d4 found three of the second.
 */
test('no CSS default easing drives motion outside the vocabulary — named or silent', () => {
  const hits = []
  for (const file of collectSources()) {
    const lines = stripComments(readFileSync(file, 'utf8'))
    lines.forEach((line, i) => {
      if (!MOTION_PROPERTY.test(line)) return
      for (const m of line.matchAll(CSS_KEYWORD_EASING)) hits.push(`${relPath(file)}:${i + 1} ${m[1]}`)
      if (TIME_LITERAL.test(line) && !CHOSEN_CURVE.test(line)) hits.push(`${relPath(file)}:${i + 1} (no curve — the browser's ease)`)
    })
  }
  assert.deepEqual(hits, [],
    'Use EASING.<role> from src/theme/tokens.js (position/size `land`, alpha/colour `fade`, ' +
    'leaving `exit`, waiting `loop`, the one overshoot `spring`):\n  ' + hits.join('\n  '))
})

test('the silent-curve reader sees what it claims to see (liveness)', () => {
  // A reader that matches nothing is indistinguishable from a clean tree (原則 #31).
  const silent = "transition: 'border-color 0.15s',"
  assert.ok(MOTION_PROPERTY.test(silent) && TIME_LITERAL.test(silent) && !CHOSEN_CURVE.test(silent))
  const chosen = 'transition: `opacity ${DURATION.hover}ms ${EASING.fade}`,'
  assert.ok(CHOSEN_CURVE.test(chosen))
  assert.ok(!TIME_LITERAL.test("background: 'linear-gradient(90deg, #7a5a24, #e8b04a)'"))
})

// ── 4. 待機のループ (ADR-166 M4d1) ───────────────────────────────────────────

/** A visual field written from a hand-rolled sine on the same line. */
const HAND_ROLLED_LOOP = /\.(opacity|emissiveIntensity|dashOffset)\s*=[^=].*Math\.(sin|cos)\(/
/** A per-call accumulator: a decimal literal added to a field every time a frame is asked for. */
const FRAME_STEP = /\+=\s*\d*\.\d+\s*$/
/** The pure motion layer owns the curves; it is the one place a sine may stand. */
const PURE_MOTION_LAYER = /Math\.js$/

test('no view hand-rolls an idle loop or steps an animation per frame — IdleMotionMath owns the waiting', () => {
  const hits = []
  for (const file of collectSources()) {
    if (PURE_MOTION_LAYER.test(file)) continue
    const lines = stripComments(readFileSync(file, 'utf8'))
    lines.forEach((line, i) => {
      if (HAND_ROLLED_LOOP.test(line)) hits.push(`${relPath(file)}:${i + 1} hand-rolled loop`)
      if (FRAME_STEP.test(line.trimEnd())) hits.push(`${relPath(file)}:${i + 1} per-frame step`)
    })
  }
  assert.deepEqual(hits, [],
    'Idle motion is a function of the loop clock with phase from identity and a reduced-motion rest — ' +
    'use idleLevel / idleBreath / dashMarch from src/view/IdleMotionMath.js:\n  ' + hits.join('\n  '))
})
