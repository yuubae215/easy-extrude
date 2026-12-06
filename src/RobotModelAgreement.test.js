/**
 * RobotModelAgreement.test.js — 「この repo で『どの腕か』を語っている宣言のうち、
 * 出荷している 1 台と食い違っている個数」を機械に数えさせる (ADR-141 / 原則 #31)
 *
 * ## 数えるべきは *在る宣言* ではなく *一致していない宣言* である
 *
 * ADR-141 以前、「どの腕か」を語る源は 5 つあり、どれも互いを見ていなかった:
 * 描く URDF (UR5e) · `REACH_PRESETS` の 3 本 (うち 2 本は存在しない腕) ·
 * 文書の `f_robot.attrs.reach` · バックエンド受け入れフィクスチャ。
 * **どれも単体では正しく読める** — 食い違いは、2 つを同じ視野に入れたときだけ
 * 見える。そして 2 つを同じ視野に入れる場所は、この検査が書かれるまで repo の
 * どこにも無かった (§1.1 の違反は「値が違う」ことではなく「著者が複数いる」こと)。
 *
 * ## 母集団
 *
 * `examples/*.json` を走査して **reach を語っている宣言を全部拾う** (在る宣言を
 * 辿るのではなく、*語っている* ものを列挙して 1 台と突き合わせる)。新しい
 * example が 1.3 m の腕を宣言した日に、表へ足すのを忘れても母集団に入る。
 *
 * ## 宣言された除外 (原則 #29 — 対象外は「宣言」であって沈黙ではない)
 *
 * `templates/` は**フロントの examples ではない** — CLAUDE.md が明示的に分けて
 * いるとおり、バックエンドレイヤ付属の受け入れフィクスチャ
 * (`core/tests/test_templates.py` が消費) である。あそこの `reachMin 0.4 /
 * reachMax 0.95` は「画面に描かれている腕」ではなく、ソルバを特定の包絡で試す
 * ための**意図的に別の腕**なので、統一の対象にしない。*しないこと*を宣言して
 * 数える — 宣言の無い不一致は「誰も考えなかった不一致」と区別がつかない。
 */

import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readdirSync } from 'node:fs'
import { join } from 'node:path'
import { REPO_ROOT, readFileSync } from './census/sources.js'
import {
  ROBOT_MODELS, SHIPPED_ROBOT_MODEL_ID, robotModelById,
} from './domain/robotModel.js'

/** 統一の対象にしないもの、と理由。 */
const DECLARED_EXCLUSIONS = Object.freeze({
  'templates/': 'backend acceptance fixtures — deliberately a different envelope (CLAUDE.md: examples とは別物)',
})

const MM_PER_M = 1000

/** `examples/*.json` が語っている reach 宣言を全部拾う。 */
function declaredReaches() {
  const dir = join(REPO_ROOT, 'examples')
  const out = []
  for (const name of readdirSync(dir)) {
    if (!name.endsWith('.json')) continue
    const doc = JSON.parse(readFileSync(join(dir, name), 'utf8'))
    for (const fact of doc.given ?? []) {
      const reach = fact?.attrs?.reach
      if (!reach || typeof reach.value !== 'number') continue
      out.push({ file: `examples/${name}`, ref: fact.ref, ...reach })
    }
  }
  return out
}

test('母集団が空でない — 走査が壊れたら「不一致 0 件」ではなく落ちる', () => {
  // 空の母集団は「全件一致」と区別できない (ADR-115)。
  const found = declaredReaches()
  assert.ok(found.length >= 2,
    `examples から reach 宣言を ${found.length} 件しか拾えなかった — 走査が壊れている`)
})

test('サンプルシーンが語る腕は、Add が挿す腕と同じ 1 台である', () => {
  const shipped = robotModelById(SHIPPED_ROBOT_MODEL_ID)
  const expectedMM = shipped.reach.reachMax * MM_PER_M

  const disagreeing = []
  for (const decl of declaredReaches()) {
    // 単位は宣言されている (mm / m)。既定で埋めない — 単位の無い数は比較できない。
    const mm = decl.unit === 'mm' ? decl.value
      : decl.unit === 'm' ? decl.value * MM_PER_M
      : null
    if (mm === null) {
      disagreeing.push(`${decl.file} :: ${decl.ref} — reach に単位が宣言されていない (${decl.unit})`)
      continue
    }
    if (Math.abs(mm - expectedMM) > 1) {
      disagreeing.push(
        `${decl.file} :: ${decl.ref} — ${mm} mm は出荷している ${shipped.label} の ` +
        `${expectedMM} mm ではない`)
    }
  }

  assert.deepEqual(disagreeing, [],
    '画面に描かれる腕と、文書が語る腕が違う:\n' + disagreeing.join('\n'))
})

test('統一しないものは宣言されている（沈黙ではない）', () => {
  // 除外が 0 件になったらこの行を消す。*在る* ことではなく *宣言されている* ことを問う。
  assert.ok(Object.keys(DECLARED_EXCLUSIONS).length > 0)
  for (const [path, reason] of Object.entries(DECLARED_EXCLUSIONS)) {
    assert.ok(reason.length > 20, `${path} の除外に理由が書かれていない`)
  }
})

test('機種の基数は N — 2 台目の義務は ADR-179 の Retires が持つ', () => {
  // ADR-141 はここで基数 1 を問い、2 台目が来た瞬間に落ちて「機種をロボット実体の
  // 属性に移す」判断を強制した。その判断は ADR-179 として起票された (UR20)。
  // 義務 (全体の定数 SHIPPED_ROBOT_MODEL_ID を AppController・robotSkeleton が
  // 読まなくなること) は ADR-179 の `Retires:` に移り、Accepted の時点で
  // `pnpm test:adr` が問う — 義務は発火させる事象の側に置く (原則 #32)。
  // ここに残すのは「その引き継ぎが実在する」ことの検査だけ。
  assert.ok(Object.keys(ROBOT_MODELS).length >= 2)
  const adr = readFileSync(
    join(REPO_ROOT, 'docs/adr/ADR-179-a-robot-says-which-arm-it-is.md'), 'utf8')
  assert.match(adr, /^- Retires: .*GREP:src\/controller\/AppController\.js::SHIPPED_ROBOT_MODEL_ID/m,
    'ADR-179 の Retires が全体の定数の退役を持っていない — 2 台目の義務が宙に浮く')
})
