#!/usr/bin/env node
/**
 * check-gsn-debt.mjs — GSN の**宣言された未支持**に母集団・満期・個数を与える (ADR-126)
 *
 * ## なぜ必要か
 *
 * 出発点はユーザーの提案である —「残しとかって GSN の要素として書いておいたら忘れずに
 * 管理されないですか? 散文にすると忘れるんですよね? GSN の構造の一部にしといて、
 * GSN 自体も hook にすれば良いのでは?」
 *
 * **半分は既にそうなっていた。** `docs/gsn/*.gsn` には `support-exploring` /
 * `support-unexplored` の goal が **30 個**あり、しかも中身が残しそのものだった:
 *
 * ```
 * goal AbsentCentreOfMassNeverBecomesTheCentroid
 * labels support-exploring
 *     assumption KeyAbsenceTestWillSettleIt
 *     summary "未着手。決着させる検査は、重心なしのリクエストで com_offset の鍵が出ないこと。…"
 * ```
 *
 * 残しと満期条件が、散文ではなく**型のあるノード**として書かれている。ADR-123 / ADR-124 で
 * 苦しんだ語彙・記法の問題がここには最初から無い。
 *
 * ## しかし hook は半分しか出来ていなかった
 *
 * `gsn_tool.py` の `check_goal_support` は支えが 0 で**未宣言**なら error にするが、
 * **宣言済み (`support-exploring` + 検査を名指しした assumption) なら永久に緑**である。
 * `check_artifacts` も、存在しない artifact パスを hard error にするのは `solution` の
 * 下だけで、`assumption` の下は意図的に warning (「planned but not yet written は正当」)。
 *
 * つまり **「宣言された未支持」に満期が無い**。名指しした検査が実在するようになっても
 * 何も落ちない — **ADR-109 力学 1 (満期が無言で過ぎる) が GSN レーンでそのまま
 * 再生産されている**。しかも 30 個ある。個数を数える ratchet も無く、`report` モードの
 * 集計は `pnpm test:gsn` が走らせないので**印字ですらない** (ADR-115)。
 *
 * ## 4 つの問い
 *
 *   G1 POPULATION — 木を持つべき ADR が木を持っている。**ADR-126 以降は必須**
 *                   (遡及しない — `Retires:` を ADR-125 以降に切ったのと同じ判断)。
 *                   cutoff 前の欠落は `DECLARED_TREELESS` に理由つきで宣言する。
 *   G2 DEBT       — 宣言された未支持 goal の個数を ratchet で縛る。**超えても下回っても**
 *                   fail。「宣言された未支持」に欄が無ければ、30 が 60 になっても
 *                   誰も気づかない (原則 #31 — 正当な非ゼロは 0 に見えない)。
 *   G3 REACH      — 満期 trigger を持たない未支持 goal の個数を ratchet で縛る。
 *                   Q5 と同じ形 — 「満期を書く欄が在る」ことと「その欄を読む機械が
 *                   在る」ことは別の事実である (ADR-109 D6)。
 *   G4 EXPIRY     — 満期の来た未支持 goal が 0 件。名指しした検査が実在するように
 *                   なったら落ちる = 「exploring を solution へ昇格させよ」。
 *   G5 ATTRIBUTION — ADR の木はすべて、事業木 `profit-growth.gsn` の solution から
 *                   **ちょうど 1 回**吊られている (ADR-153)。0 回 = 事業的な goal が
 *                   無いまま実行された投資、2 回以上 = 寄与の二重計上。どちらも
 *                   ROI_i = ΔΠ_i / I_i の分子を出せなくする。木の側に書いた
 *                   「接続は保留」は数えない — 2026-09-26 に 57 本中 52 本がその形で
 *                   吊られておらず、どの検査も緑だった (原則 #31: 数えるのは在る接続
 *                   ではなく**吊られていない木の個数**。母集団は docs/gsn の構文から導く)。
 *   G6 CATEGORY   — 吊り先が妥当か、を**独立した 2 つの申告の一致**として問う (ADR-153 D5)。
 *                   木の top goal は自分が動かす項 `term-*` と変更の種類 `change-*` を
 *                   1 つずつ名乗り、事業木の goal は自分の項 `term-*` と受け入れる変更の
 *                   種類 `admits-*` を名乗る。吊った場所の項 (祖先で最も近い term-) と
 *                   木の項が一致し、木の変更の種類が吊った場所の admits- に含まれること。
 *                   語彙は事業木から導く — 事業木に無い項・種類を木が名乗ったら throw 相当
 *                   (原則 #31: 未宣言の種を既定で通さない)。**限界:** 2 つの申告を同じ人が
 *                   同時に書けば一致させられる。問えるのは「吊った場所」と「何を変えたか」が
 *                   食い違う形 — 2026-09-27 にカテゴリを当てた段階で 102 / 105 の 2 本が見つかった
 *                   (予定先どおりに吊ると、どちらも項と種類の両方で落ちる)。
 *   G7 MIGRATION  — 型 `schema-adr` (ADR-177) に移っていない ADR の木の個数を ratchet で縛る。
 *                   「旧い木は触ったときに移す」は移っていない木にノードを与えないので、
 *                   数えなければ移し終わる日が来ない (原則 #31)。**超えても下回っても** fail —
 *                   新しい木を型の外で書けば増え、1 本移せば baseline を同じ commit で下げる。
 *                   **ADR-187 D5 以後:** 移っていない木は `frozen` (凍結 — 読むだけの記録) を宣言する。
 *                   型も凍結も名乗らない木は 0 本、凍結の本数は ratchet (増えたら fail)。
 *   G8 STATE      — ADR の木の最上位の `state` が、ADR の Status と未決の枝の数から導いた値と
 *                   一致する (ADR-187 D1)。`--fix-state` で導いた値を書き込む。
 *   G9 EVIDENCE   — solution がテストのファイルを指すなら、そのファイルは CI が走らせる範囲に
 *                   入っている (ADR-187 D2)。範囲の表は scripts/gsn-tree.mjs の CI_SCOPES。
 *   G10 TRIAL     — 当事者の実利用待ち (`owner-trial`) の個数を ratchet で縛り、満期
 *                   (`満期=DATE:YYYY-MM-DD`) がちょうど 1 つ実在する日付であることを問う (ADR-187 D3)。
 *                   **満期を過ぎても gate は落とさない** — 日付で落とすと同じ commit が翌日赤になり、
 *                   止まるのは無関係な PR を出した側になる (PR #502 レビュー)。過ぎた待ちは印字と
 *                   `gsn_tool.py review --open` の先頭で知らせる。
 *
 * ## 満期の書き方
 *
 * exploring goal の子 `assumption` の `summary` に、登録簿と**同じ語彙**で書く:
 *
 *     assumption KeyAbsenceTestWillSettleIt
 *     summary "未着手。決着させる検査は … 満期=GREP:core/tests/test_engine.py::com_offset"
 *
 * 文法と評価器は `scripts/expiry-trigger.mjs` ただ 1 箇所 (§1.1)。ここに書き写さない —
 * それは ADR-123 §実装で分かったこと 2 で見つけた欠陥の再生産である。
 *
 * ## 限界 (宣言する — 推論させない)
 *
 * - **パーサは字下げベースの素朴なもの**である。`gsn_tool.py` が正本の文法を持ち、
 *   ここは「goal の labels と子 assumption の summary」しか読まない。文法が変わったら
 *   ここも落ちる (黙って 0 件になるより落ちるほうがよい — G2 が下回りでも fail する)。
 * - **`support-unexplored` には満期を求めない。** 「まだ何も名指ししていない」が
 *   その状態の定義なので、満期を書けというのは矛盾である。G3 の母集団は exploring のみ。
 *
 * 使い方: pnpm test:gsn-debt   (CI の gate ジョブからも実行)
 *
 * @see docs/adr/ADR-126-a-deferral-that-is-a-claim-belongs-to-the-argument.md
 */

import { readdirSync, readFileSync, existsSync } from 'node:fs'
import { join, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'

import { adrStatuses } from './adr-status.mjs'
import { hasExpiryTrigger, evaluateTriggers, evaluateDate, TRIGGER_HELP } from './expiry-trigger.mjs'
import { summaryText } from './gsn-summary.mjs'
import { BUSINESS_TREE, TAG, collectHungTrees, collectHangSites, topGoalLabels } from './gsn-attribution.mjs'
import { readGsn, topGoal, countOpenBranches, derivedTopState, ciScopeOf, ciScopeDrift, CI_SCOPES } from './gsn-tree.mjs'
import { writeFileSync } from 'node:fs'

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..')
const GSN_DIR = join(ROOT, 'docs', 'gsn')
const ADR_DIR = join(ROOT, 'docs', 'adr')

/**
 * 木を持つべき ADR の cutoff。**ADR-126 以降は必須。**
 *
 * `.claude/skills/adr/SKILL.md` は「ADR を起票するなら GSN も起こす(無条件)」と既に
 * 規律を持っているが、**それを問う機械が無かった** — 規律が在ることと、守られたかを
 * 数える場所が在ることは別の事実である (ADR-115 と同じ形)。実測で ADR-115 / 116 / 117 に
 * 木が無く、逆に未実装の ADR-119 / 121 / 122 には在った。
 *
 * 遡及しない理由: 歴史 ADR 125 本に木を書くのは churn に対して得るものが無い
 * (`Retires:` を ADR-125 以降に切ったのと同じ判断)。
 */
const TREE_REQUIRED_FROM = 126

/**
 * cutoff より前で木を持たない ADR のうち、**書かないと決めたもの**。
 *
 * 空にしない — cutoff 前は「木が無い」が既定なので、ここに並ぶのは「将来書くつもりが
 * あるか、無いと決めたか」を人が判断した分だけである。今日は 0 件 (誰も判断していない)
 * ことを宣言しておく: **判断していないことと、判断して不要としたことは違う**。
 */
const DECLARED_TREELESS = new Map([])

/**
 * **support ラベルの種の宣言** — prefix で推論しない。
 *
 * 初版は `startsWith('support-')` で数え、**57 個**を報告した (実測は 30)。原因は
 * **第 3 のラベル `support-verified`** で、これは「支えが在る」= *逆の意味*である。
 * prefix は「support について何か言っている」しか意味せず、その符号を持たない。
 * 未宣言の種で throw する形にすれば、4 つ目のラベルが生まれた日に落ちる
 * (`EXPLICIT_DEFAULTS` / `PLACEMENT_BY_KIND` と同じ形 — 原則 #31)。
 */
const SUPPORT_LABELS = new Map([
  ['support-exploring', 'unsupported'],    // 探索中 — 決着させる検査を名指し済み
  ['support-unexplored', 'unsupported'],   // 未探索 — まだ何も名指ししていない
  ['support-verified', 'supported'],       // 証拠あり (逆の意味 — 債務ではない)
])

/**
 * G2 — 宣言された未支持 goal の個数 (実測値。目標値ではない)。
 *
 * **30 であって 31 ではない。** 前段の棚卸しで grep が 31 と数えたのは、adr-105 の
 * summary が散文の中で `support-unexplored` に**言及**していたからである — 言及と
 * 宣言を区別できないという ADR-124 の欠陥が、その ADR を書いた本人の計測にも出た。
 * ラベルを構造として読む本パーサが正しい。
 */
// 2026-08-14: ADR-119 D1 (target の契約宣言 + 両端の準拠テスト) が決着し 30 → 29。
// 同日 ADR-127 (UR の解析解 IK) が木を起こし +1 で 30。増えた 1 個は
// `TheFlangeConventionMatchesWhatTheFrontDraws` — **core/ 内では原理的に決着しない**
// 主張である (自己整合な誤った規約も往復検査を通る) ため、証拠はフロント配線と同時。
// 満期は機械可読なので G3 の分子には乗らない。
// 2026-08-14 (同日 3 度目): ADR-128 が 2 件決着させて 30 → 28。ADR-119 の
// `UnstatedAndStatedAnywhereAreDistinguishable` (D2/D3 の純粋層 + 文書往復) と、
// ADR-127 の `TheFlangeConventionMatchesWhatTheFrontDraws` — 後者は上のコメントが
// 予告したとおり**フロント配線と同時**に決着した (満期 trigger が実際に発火し、
// G4 が「exploring を solution へ昇格させよ」と言ってきた)。ADR-128 自身の木は
// 未支持 goal を 1 つも持たない (3 つとも solution が在る) ので +0。
// 2026-08-14 (同日 4 度目): ADR-129 (Proposed・未実装) の木が **4 goal** を足して 32。
// 起票と同時に木を起こす規律 (adr skill §GSN 併設) の帰結で、Proposed の ADR は
// 定義上ほぼ全部の goal が exploring になる — この 4 件は「借金が増えた」のではなく
// **借金が可視化された**ぶんである。4 件とも機械可読な満期を持つので分子 (G3) は動かない。
// 2026-08-14: 32 → 28。ADR-129 の 4 goal に証拠が付いた (D1/D2/D3 が実装され、
// 往復・対照・入口の個数を焼いた検査が実在する) ので exploring から solution へ昇格した。
// 下げるのも意図的な行為である — 債務を払ったのに baseline が古いままだと、
// 「いま いくつ未支持か」が再び記憶の中の数になる (ADR-103)。
// 2026-08-14 (同日 5 度目): 28 → 29。ADR-132 の木が 1 goal を足した
// (`TheJoinIsExercisedOnMovedRealGeometry` — 文書を読み込んだ状態で Solid を動かし、
// 掴む場所の宣言が動いた先に付いてくることを実機で通していない)。**ADR 本文が
// 「この証拠が構造的に見逃すもの」として自分で名指しした限界**を、散文ではなく
// 数えられる場所へ降ろしたぶんである — 散文の限界は誰も数えないので、宣言した
// 瞬間から静かに消える。機械可読な満期 (GREP) を持つので分子 (G3) は動かない。
// 2026-08-15: 29 → 34。ADR-133 (Proposed・未実装) の木が **5 goal** を足した
// (ContainerCompilesToFiveRoleTaggedSolids / WorkpieceBatchCompilesToNSolidsUnderTwoPlacementPolicies /
// RoleTaggedWallsAreExcludedFromPickableTargetsButRemainObstacles /
// ObstacleDeclarationExtendsToOrientedBoxesWithoutMovingWhoSolvesInterference /
// ScatterOverlapIsAcceptedAsCosmeticNotPhysicallyResolved)。ADR-129 の先例と同形:
// 起票と同時に木を起こす規律 (adr skill §GSN 併設) の帰結で、Proposed の ADR は
// 定義上ほぼ全部の goal が exploring になる — 借金が増えたのではなく可視化された
// ぶんである。5 件とも機械可読な満期 (PATH/GREP) を持つので分子 (G3) は動かない。
// 2026-09-18: 34 → 35。ADR-136 (Accepted・実装済み) の木が 1 goal を足した
// (`RobotSkeletonAndDefaultAddedGeometryShareTheMmScale` — ロボット骨格の見た目の
// スケールが Solid と一致することは、RobotStage が THREE.js/URDFLoader 依存で
// node --test レーンに乗らないため自動テストで焼けず、pnpm dev の目視確認に委ねる)。
// 機械可読な満期 (PATH:e2e/robot-scale-parity.spec.js — 将来 e2e が現れたら昇格判定)
// を持つので分子 (G3) は動かない。
//
// 2026-09-19: 35 → 34。その満期が ADR-137 で到来した — G4 EXPIRY が
// `PATH:e2e/robot-scale-parity.spec.js` の実在を検知して fail し、goal を
// support-verified へ昇格させた。**満期が実際に発火して借金が減った初めての例**で、
// ADR-126 が作った仕組みが印字ではなく機械であることの実測でもある。同時にこれは
// 「手動確認に委ねる」と宣言した借金の典型的な末路の記録でもあり — その目視確認は
// 一度も実行されず、見た目の主張は見た目を見ないレーンで緑のまま ADR-137 の欠陥
// (起動直後に何も描かれない) を出荷しかけた。
//
// 2026-09-19: 34 → 35。同じ PR で ADR-137 の木が exploring を 1 つ足した
// (`TheOpeningShotIsPreservedNotReinvented` — 開幕ショットの画角が従来と同じである
// ことの根拠が、逆算値とカメラ距離の一致 + main 対比のスクリーンショット目視だけで、
// e2e は frustum 内在しか見ないため『霧で沈む』『黒いマテリアル』の類を原理的に
// 通過する)。満期は機械可読 (PATH:e2e/boot-visual-regression.spec.js) なので分子
// (G3) は動かない。差引きゼロだが**両方向を宣言する** — 昇格 1 件と新規 1 件が
// 相殺して 34 のままなら、動きが 2 つあったこと自体が見えなくなる (ratchet が
// 超えても下回っても fail する理由と同じ)。
// 2026-09-19: 35 → 37。ADR-137 (Proposed・未実装) の木が 2 goal を足した
// (`UndeclaredScaleDependentQuantitiesAreCounted` — 三種のどれでもない尺度依存量を
// 数える ratchet census がまだ無い / `BootFramingGoesThroughTheOneDerivation` —
// 起動直後の framing が導出を通ることは見た目の事実なので node --test レーンが
// 構造的に見えず、決着は e2e)。ADR-133 の先例と同形で、起票と同時に木を起こす規律
// (adr skill §GSN 併設) の帰結 — Proposed の ADR は定義上ほぼ全部の goal が
// exploring になる。**この 2 件は ADR-136 のレビューで実測された欠陥**であって
// 予測ではない (前後スクリーンショットと 1293/1293 green の測り直し) — 借金が
// 増えたのではなく、散文にしか無かった限界が数えられる場所へ降りたぶんである。
// 2 件とも機械可読な満期 (PATH:src/WorldUnitCensus.test.js ·
// PATH:e2e/boot-framing.spec.js) を持つので分子 (G3) は動かない。
// 2026-09-19 (同日 2 度目): 37 → 35。ADR-137 の 2 goal に証拠が付いた
// (`UndeclaredScaleDependentQuantitiesAreCounted` ← src/WorldUnitCensus.test.js /
// `BootFramingGoesThroughTheOneDerivation` ← e2e/boot-framing.spec.js)。同日に上げて
// 同日に下げたのは、ADR を起票した PR と実装した PR が同じセッションで連続したため
// であって、借金が往復したわけではない — **上げ下げの両方が記録として要る**
// (下げないと「今いくつ未支持か」が再び記憶の中の数になる — ADR-103)。
// 2 件とも満期 (PATH:…) が実在するファイルになったので分子 (G3) も 10 → 8 へ戻る。
// 2026-09-20: 35 → 39。ADR-139 (Proposed・未実装) の木が 4 goal を足した
// (ContradictoryFramesCannotBeConstructed / HandednessErrorsAreDetectableByTheTestItself /
// UndeclaredIngressIsRefusedNotDefaulted / ExportStampsTheFrameItWrote)。ADR-133 / ADR-137
// 初版と同形で、起票と同時に木を起こす規律 (adr skill §GSN 併設) の帰結 — Proposed の
// ADR は定義上ほぼ全部の goal が exploring になる。4 件とも機械可読な満期 (PATH:…) を
// 持つので分子 (G3) は動かない。**うち 1 件は「まだ決めていない」を運ぶ**
// (LegacyFileMigrationIsDeclaredUndecided — 既存ファイルの移行 UI を今決めると画面設計を
// 先取りするので、対象外とは書かずに未決として数える。DEF-034/035 と同じ扱い)。
// 2026-09-20: 35 → 39。ADR-137 と**並行に別セッションで書かれた** ADR-138 / ADR-139 が
// main へ合流したぶん。ADR-138 の 3 goal はすべて support-verified (実装込みなので
// 借金を増やさない) で、増えた 4 件は ADR-139 (Proposed・未実装) の木である
// (ContradictoryFramesCannotBeConstructed / HandednessErrorsAreDetectableByTheTestItself /
// UndeclaredIngressIsRefusedNotDefaulted / ExportStampsTheFrameItWrote)。起票と同時に
// 木を起こす規律 (adr skill §GSN 併設) の帰結で、Proposed の ADR は定義上ほぼ全部の
// goal が exploring になる。4 件とも機械可読な満期 (PATH:…) を持つので分子 (G3) は
// 動かない。**うち 1 件は「まだ決めていない」を運ぶ** (LegacyFileMigrationIsDeclaredUndecided
// — 既存ファイルの移行 UI を今決めると画面設計を先取りするので、対象外とは書かずに
// 未決として数える。DEF-034/035 と同じ扱い)。
// 2026-09-20 (3 度目): 39 → 43。ADR-140 / ADR-141 の木が 2 本ずつ足した。**4 件とも
// 実装は済んでいる** (両 ADR とも Accepted) 点が上の 2 回と違う — 増えたのは
// 「実装が未着手だから未支持」ではなく、**この形の証拠では原理的に届かない主張**を
// 隠さず宣言したぶんである:
//   - ThePointerActuallySelectsTheArmInTheRunningApp (ADR-140, exploring・満期あり)
//     — 純粋な決定は 16 本の検査で焼いたが、候補を*集める*側 (RobotStage.raycast の
//     距離) は問うていない。「実際にクリックして選べる」は人が画面で見るしかない。
//   - TheFallbackHitBoxesAreTheRightSizeOnScreen (ADR-140, unexplored・満期なし)
//     — ADR-136 以後 ±0.4 world-unit は ±0.4 mm を意味する。優先順位の決定であって
//     当たり判定の広さの決定ではないのでスコープ外にしたが、**対象外とは書かずに
//     未決として数える** (ADR-138 の census に当てるか別 ADR かが未決)。
//   - DeclaringADifferentArmIsAllowedButNeverSilent (ADR-141, exploring・満期あり)
//     — 純粋側 (reachDisagreements) は焼いたが、それが*画面に出る*ことは焼いていない。
//     パネルの分岐は JSX + zustand に住み node --test レーンから構築できない。
//   - TheWholeEnvelopeIsTraceableNotJustItsMaximum (ADR-141, unexplored・満期なし)
//     — 帯の検査は reachMax しか縛らない。reachMin / wristConeHalfAngle は実質的に
//     宣言されただけの数で、reachProvenance はこの 2 つを指していない。
// 満期を持つのは 2 件 (PATH:e2e/click-target.spec.js / PATH:e2e/reach-declaration.spec.js)
// なので、分子 (G3) は 2 件ぶん増える。**実装済みの ADR が借金を増やすのは正常である** —
// 増えないのは「証拠が届かない範囲を宣言しなかった」ときだけで、それは借金が無いのでは
// なく数えていないだけ (原則 #31)。
// 2026-09-20 (4 度目): 43 → 44。ADR-142 (Accepted・実装済み) の木が 1 goal を足した。
//   - ThePointerActuallySeesTheRobotAfterPickingATemplate (ADR-142, exploring・満期あり)
//     — 純粋な既定値の反転 (defaultExplicit) は unit で焼いた。「実際のブラウザで
//     テンプレートを選ぶとロボットが描かれる」ことは、テンプレート選択 (_selectLayoutTemplate)
//     を通る e2e が repo に 1 本も無い (調査済み) ため、まだ人が見るしかない。
// 満期は機械可読 (PATH:e2e/smoke.spec.js) なので分子 (G3) は動かない。
// 2026-09-21: 43 → 47。ADR-144 (Proposed・未実装) の木が 4 goal を足した
// (ApproximateSearchReusesExistingFkSamplingWithNoNewSolverEquations /
// ClientApproximationIsStructurallyDistinctFromTheWireReachSolution /
// GateIsTheExistingUndeclaredFactNotANewEnvironmentFlag /
// SinglePreviewEntryPointIsExtendedNotDuplicated)。ADR-129/133/137/139 の先例と同形で、
// 起票と同時に木を起こす規律 (adr skill §GSN 併設) の帰結 — Proposed の ADR は定義上
// ほぼ全部の goal が exploring になる。4 件とも機械可読な満期 (PATH:src/robotics/
// ApproximateReachPreview.test.js · GREP:src/controller/GraspController.test.js ·
// GREP:src/domain/robotConfig.test.js) を持つので分子 (G3) は動かない。
// 2026-09-21 (同日・実装後): 47 → 43。ADR-144 を実装し、上の 4 goal がすべて
// support-verified になった (満期は 4 件とも実在する検査として現れた: ユニット 2 本 +
// e2e S11/S11b + ajv 準拠)。**下回りも落とすのがこの定数の規律** — 払った借金を
// baseline に残すと、次に増えたとき「増えた」が見えなくなる (ADR-103)。同じ木は
// 支えつきの goal を 1 つ足している (画素側の TheArmActuallyMovesOnAStaticHost…) が、
// 支えがあるので未支持の数には乗らない。分子 (G3) は 4 件とも機械可読だったので不変。
// 2026-09-21 (同日・別ADR): 43 → 47。ADR-145 (Proposed・未実装) の木が 4 goal を足した
// (ForwardKinematicsChainReturnsEachJointOriginNotOnlyTheFlange /
// NaiveArmSweepCollisionCheckerDetectsPedestalIntrusion /
// ProtocolExtensionKeepsTheWireAndExistingCheckersUnchanged /
// UndeclaredKinematicsFallsBackToPathOnlyCheckingWithoutSilentBehaviorChange)。
// ADR-144 と同じ先例 — Proposed の ADR は定義上ほぼ全部の goal が exploring になる
// (adr skill §GSN 併設: 起票と同時に木を起こす規律は無条件)。4 件とも機械可読な満期
// (GREP:core/easy_extrude_core/engine/ur_kinematics.py・feasibility.py・
// core/tests/test_engine.py) を持つので分子 (G3) は動かない。
// 2026-09-21 (同日・実装後): 47 → 43。ADR-145 を実装し、上の 4 goal がすべて
// support-verified になった。ADR-144 のときと**同じ日に同じ振れ方**をしたので記録して
// おく — 起票と実装が同日に並ぶと baseline は上がって下がるが、上がったまま忘れられた
// 日があれば「宣言された未支持」は静かに増える。下げるのを忘れないための痕跡がこの行。
// 2026-09-21 (同日・3 件目): 43 → 44。ADR-146 が支えの無い goal を **1 つ意図的に**
// 足した — D1 アイデア軸 (「コスト関数・重み・ランキングは core/ のみ」) は
// **コードの構文から導出できない**ので機械に降ろせていない。降ろせないものを
// support-verified と名乗らせるほうが害が大きいので、未支持のまま宣言して数える
// (ADR-146 の最も弱い辺。DEF-039 と同じ番地で満期を持つ)。
// 2026-09-22: 44 → 45。ADR-148 が支えの無い goal を **1 つ意図的に** 足した —
// 描画スタイルを往復切替したときに geometry/material が実際に解放されたかは、
// **どのレーンも数えていない**。`RobotStage._disposeTree` は書いたが、解放の
// *個数* を問うには renderer の `info.memory` を露出させる判断が要り、この PR の
// 範囲を超える。e2e の往復は「壊れていないこと」を示すだけで解放は示さないので、
// support-verified と名乗らせずに未支持のまま宣言して数える (原則 #29 の二状態 —
// 「対象外」とは書かない)。満期は機械可読: AppController.js の
// "Console-level for now" が消えたとき = UI トグルが付き往復が常用操作になる日。
// 2026-09-22: 45 → 47。ADR-149 がその満期を実際に到来させた (Retires: で件の行を
// 消した) — が、到来したのは「往復が常用操作になる前提条件」であって「disposal 計測の
// 証拠が実在するようになった」ではないため、ADR-148 側の goal は support-verified へは
// 昇格させず、旧 assumption の文面だけを事実 (満期到来・証拠は依然として無い) に合わせて
// 更新した。あわせて ADR-149 自身が支えの無い goal を **2 つ** 意図的に足した —
// (1) UI トグルの失敗経路 (route abort による e2e) はこの PR で見送り (満期は機械可読:
// PATH:e2e/robot-appearance-failure.spec.js)、(2) 上記の disposal 計測をどう引き継ぐかの
// 判断そのもの (DEF-042、番号未定の ADR が起票されるまで機械可読な満期を持てない)。
// 45 → 47 の内訳は 47(+2, ADR-149 の新規未支持 2 件) であり、ADR-148 側は goal 数も
// support ラベルも変えていない (assumption の文面更新のみ)。
// 2026-09-23: 47 → 48。ADR-150 が支えの無い goal を **1 つ意図的に** 足した —
// `WhatThisDidNotDoIsCounted`: 当事者依頼のうち触れなかった 2 つ (単体/トレー内の
// ピック検証の分割 = DEF-043、シーンの tcp フレームの seed がフランジのまま = DEF-044)。
// どちらも登録簿の行で満期は機械可読 (PATH:pick-sequence-response.schema.json /
// GREP:robotSkeleton.js::TOOL_LENGTH_M)。ADR-150 の他の 5 goal はすべて support-verified。
// 2026-09-23 (同日・別ADR): 48 → 51。ADR-151 (Proposed・起票のみ — 当事者の指示) の木が
// 3 goal を足した (TCP の印がツール先端に追従 / tcp 実体 0 個 + 移行警告 / tcpOrientation の
// 導出)。ADR-144/145 の先例どおり、実装して support-verified に上がった日に下げる。
// 3 つとも満期は機械可読 (GREP:src/view/RobotStage.js::_attachTcpMarker)。
// 2026-09-23 (ADR-151 実装): 51 → 49。起票時の 3 goal (印の追従 / 保存された tcp /
// ワイヤの導出) が e2e・unit の solution で支えられて verified になり、第二段 (DEF-045 —
// 取付けの 6 自由度をワイヤと core/ へ) の goal が 1 つ exploring として増えた (差し引き −2)。
// 満期は機械可読 (GREP:…grasp-search-request.schema.json::toolMount)。
// 2026-09-25: 49 → 53。ADR-152 (Proposed・起票のみ — 当事者の指示「まず ADR をかためる」) の
// 木が 4 goal を足した (手の形 = 判定の形 / どう掴むかの宣言と幅の測り方 / 全宣言欄の 3D
// 確認 / request のみの契約追加)。ADR-144/145/151 の先例どおり、実装して support-verified に
// 上がった日に下げる。4 つとも満期は機械可読 (GREP:grasp-search-request.schema.json::closingAxis
// ほか) なので分子 (G3) は動かない。
// 2026-09-26: 53 → 55。ADR-152 を当事者レビューで改稿 (把持仕様・把持戦略の語彙と
// 「+x ってどこ?」の確認を追加、response 版上げを決定) し、木が 2 goal 増えた
// (GraspSpecsAndStrategyAreSayable / PlusXIsSeenOnTheObject — 旧 HowToGraspIs… を
// 語彙と判定の 2 つに割った差し引き)。6 つとも満期は機械可読なので分子 (G3) は動かない。
// 2026-09-26 (同日・実装): 55 → 49。ADR-152 を実装し 6 goal がすべて support-verified に
// 上がった (証拠: graspFeature / robotHand / robotTool / GraspDeclarationConfirmation の
// node --test、core/tests/test_grasp_specs.py、test:contract v7、e2e/grasp-declaration.spec.js)。
// 6 つとも満期は機械可読だったので分子 (G3) は動かない。
// 2026-09-29: 49 → 52。ADR-156 (Proposed・起票のみ — 当事者の指示「今回は ADR だけで」) の
// 木が 3 goal を足した (最良 1 点・外れる 0 点 / 欠けた入力は採点しない / 長さ単位が消える)。
// ADR-151/152 の先例どおり、実装して support-verified に上がった日に下げる。3 つとも満期は
// 機械可読 (GREP:core/tests/test_engine.py::suction_hold) なので分子 (G3) は動かない。
// 同日 (当事者レビュー): 52 → 53。ADR-156 D6「外れる候補は落とさず、札は 0 点から導出」の
// goal を 1 つ足した。満期は機械可読 (GREP:src/view/GraspScoreMath.test.js::suction_hold)。
// 2026-09-30: 53 → 46。ADR-121 (3 goal) と ADR-156 (4 goal) を同じ PR で実装し、7 goal が
// すべて support-verified に上がった (証拠: core/tests/test_engine.py の suction_hold 群、
// test_contract_conformance.py の推定 census、GraspScoreMath / GraspDeclarationConfirmation /
// targetMass の node --test)。ADR-156 の 4 つは機械可読な満期が G4 で発火して昇格を求めた。
// 2026-09-30 (同日): 46 → 50。ADR-158 (Proposed・起票のみ — 当事者の指示「設計思想と
// 使う場面の分析を残しておいて」) の木が 4 goal を足した (当たりとして描くのは判定した標本
// だけ / fps は契約に届かない / 使う場面に効く / 進入スライドと取り違えない)。先例どおり
// 実装して support-verified に上がった日に下げる。4 つとも満期は機械可読 (満期=ADR-158 /
// PATH:src/view/GraspReplayMath.test.js / PATH:e2e/grasp-replay.spec.js /
// PATH:src/view/GraspReplayMath.js) なので分子 (G3) は動かない。
// 2026-10-04: 50 → 54。ADR-163 (Proposed・起票のみ — 当事者の指示「ADRは起こしておいて」) の
// 木が 4 goal を足した (連結成分をリンクごと入れる / 拒否は言えない種だけ / undo 1 回 / 画面が
// DEF-060 を言わない)。先例どおり実装して support-verified に上がった日に下げる。4 つとも満期は
// 機械可読 (満期=ADR-163 / GREP:src/domain/sceneAdoption.js / GONE:…::DEF-060) なので分子 (G3) は動かない。
// 2026-10-04 (同日): 54 → 50。ADR-163 を実装し (Accepted)、4 goal すべてが support-verified に
// 上がった (証拠: sceneAdoption.test.js / ScreenAdoption.test.js の node --test、e2e/grasp-stub.spec.js S16)。
// 2026-10-11: 50 → 59。ADR-164 / ADR-165 / ADR-166 (Proposed・起票のみ — 当事者の指示「ADR に起こして」、
// 演出は「計画してくれた記録は残しておいてね」) の木が 3 goal ずつ足した (宣言の住所 / 判定基準の聞き取りと
// 合意 / 演出の刷新)。先例どおり実装して support-verified に上がった日に下げる。9 つとも満期は機械可読
// (満期=ADR-164 / ADR-165 / PATH:… / GREP:CLAUDE.md::… / GONE:…::The\sBlueprint\sdevice) なので分子 (G3) は動かない。
// 2026-10-11 (同日): 59 → 58。ADR-166 M1 (演出の棚卸しと採点) を実施し、EveryMotionSurfaceIsScored が
// support-verified に上がった (証拠: docs/motion/inventory.md と MotionInventoryCoverage.test.js の node --test)。
// 2026-10-11 (同日): 58 → 56。ADR-164 PR1 (D1 + D5) で APanelShowsOnlyItsOwnersDeclarations
// (DeclarationOwnership.test.js の census) と RealisticAppearanceFallsBackWithoutAToggle
// (robot-appearance e2e のフォールバック) が support-verified に上がった。残る 1 つ
// (把持の関係の行 — D2) は PR2 で上がる。
// 2026-10-11 (同日): 56 → 55。ADR-164 PR2 (D2) で AGraspIsARelationRowAndABrokenOneIsVisible が
// support-verified に上がった (graspRelation.test.js の node --test と grasp-stub e2e S17)。
// 2026-10-11 (同日): 55 → 54。ADR-165 PR1 (D1 + D2 の語彙と未聴取の census) で
// UnaskedCriteriaAreCountedUntilZero が support-verified に上がった (CriteriaElicitation.test.js の
// node --test)。D6 の goal の満期は ADR-165 の Accepted で発火してしまうので PATH へ張り替えた —
// 機械可読のままなので分子 (G3) は動かない。
// 2026-10-12: 54 → 53。ADR-165 PR2 (D4 の合意後 + D5) で TheAgreedLineMovesOnlyByApprovedProposal が
// support-verified に上がった (CriteriaLine.test.js の node --test)。
// 2026-10-12: 53 → 52。ADR-165 PR4 (D6 — 契約 v9 + core/ の criteria レーン) で
// IndicatorValuesComeOnlyFromCore が support-verified へ (満期 = src/CriteriaIndicatorCensus.test.js)。
// 2026-10-12: 52 → 51。ADR-166 M2 (モーション・アイデンティティと作業セルの背景) で
// MotionIdentityIsFixedInOnePlace が support-verified へ (src/MotionIdentity.test.js の node --test)。
// 2026-10-12 (同日): 51 → 51。ADR-166 M3a (床の光) で AnnotationsAreLightOnTheFloorAndReadFromAnyAngle が
// support-verified へ (MapVisualMath.test.js / FloorLightGeometry.test.js)。M3 を 2 本に割ったので、M3b
// (選択・消滅・置く前) の goal AnnotationsSelectAndLeaveAsLight が exploring で 1 つ増えた — 満期は
// 機械可読 (GREP:src/view/MapVisualMath.js::exitFrame) なので分子 (G3) は動かない。
// 2026-10-12 (同日): 51 → 50。ADR-166 M3b で AnnotationsSelectAndLeaveAsLight が support-verified へ
// (MapVisualMath.test.js のライフサイクル / 選択 + AnnotationLifecycle.test.js の構文 census)。満期に
// 書いた `exitFrame` は `lifecycleEnvelope` という名で実装された (退場だけでなく入場も運ぶため) — 満期の
// GREP ではなく goal の昇格で決着させた。
// 2026-10-12 (同日): 50 → 51。ADR-166 M4 を 4 段に割った (当事者合意)。M4a の StateCuesFollowTheirTargets は
// support-verified で生まれ (CueFollowMath.test.js)、残り 3 段を 1 つの goal RemainingMotionMeetsTheStandard
// (exploring) として宣言した — 満期は機械可読 (GREP:docs/motion/inventory.md::M4d\s✓) なので分子 (G3) は動かない。
// 2026-10-14: 51 → 50。ADR-166 M4d4 (DOM の開閉と既定曲線の禁止) で最後の exploring goal
// (RemainingSubStagesCloseTheirRows → DomOpensAndClosesOnTheVocabulary) が support-verified へ
// (MotionIdentity.test.js / NodeEditorFlash.test.js の node --test)。ADR-166 の木に未支持の goal は 0。
// 2026-10-21: 50 → 55。ADR-168 (Proposed — 関係を向き・接触・可動性の 3 軸で言う語彙) を起票し、
// 実装前の 5 goal を exploring で宣言した。満期はどれも機械可読 (満期=ADR-168 — Accepted で発火) なので
// 分子 (G3) は動かない。S1〜S3 の実装で support-verified へ上がるたびに下げる。
// 2026-10-21 (同日): 55 → 56。O3 の決着 (見る人 ≠ 主張した人 — ADR-168 D5) で goal EachClaimKeepsItsClaimant を
// exploring で足した (満期=ADR-168 — 機械可読なので G3 は動かない)。
// 2026-10-22: 56 → 53。ADR-168 S1 で HorizontalDirectionNamesItsViewer / TwoSidesSayBetweenAndClamped /
// EachClaimKeepsItsClaimant が support-verified へ (arrangement / arrangementGeometry / ArrangementReport の
// node --test)。ADR-168 が Accepted になり満期=ADR-168 が発火するので、残る 3 goal の満期は S1b / S2 / S3 の
// 番地へ張り替えた (どれも機械可読 — G3 は動かない)。
// 2026-10-24: 53 → 52。ADR-168 S1b で StatusIsDiscreteAndVisible が support-verified へ
// (ArrangementConfirmation / ArrangementController の node --test + e2e/arrangement-status.spec.js)。
// 2026-10-24: 52 → 42。散文満期 24 個の棚卸しで、**実装済みなのに昇格し忘れていた** 10 個を
// support-verified へ: ADR-110 ×3 / ADR-111 ×3 / ADR-112 ×3 (どれも 2026-08-05 に Accepted・実装済みで、
// assumption の summary には『実測 (2026-08-05)』とまで書いてあった) と ADR-081 の ConeAxisIsTcpOriented
// (ADR-084 の tcp_orientation は core に入り pytest が在った)。根拠のテストは同日すべて再実行した。
// 満期が散文だったので G4 は発火できなかった — 散文満期は「満期が来たことを機械が知りえない」だけでなく、
// **決着したことも知りえない**。
// 2026-10-26: 42 → 41。ADR-168 S2-2 で EachAxisIsItsOwnWord が support-verified へ (LegacyRelations /
// LayoutSchema / SceneSchema / DocBuilder / ContextService の node --test)。満期 GONE:…SpatialLink.js::'above'
// が発火し、DEF-071 も同じコミットで決着。
// 2026-10-31: 41 → 40。ADR-168 S3 で HangingIsDerivedFromTheAxes が support-verified へ (LinkNetworkLayout /
// support / ArrangementController の node --test)。満期 GREP:…LinkNetworkLayout.js::mobilityBetween が発火した。
// 2026-11-01: 40 → 38。ADR-158 再生の段 R2 で WhatIsDrawnAsAHitWasJudged と FrameRateNeverReachesTheWire が
// support-verified へ (GraspReplayMath / GraspController の node --test)。満期 PATH:src/view/GraspReplayMath.test.js
// が発火した。残る 2 つ (場面に効く / 進入スライドと区別できる) は絵の証拠 = e2e/grasp-replay.spec.js へ張り替え。
// 2026-11-05: 38 → 42。ADR-170 (Proposed — 床は地区への所属から) を起票し、実装前の 4 goal を exploring で
// 宣言した。満期はどれも機械可読 (満期=ADR-170 — Accepted で発火) なので分子 (G3) は動かない。
// 2026-11-07: 42 → 41。ADR-170 S1 で OneThingStandsOnOneHeight が support-verified へ (zone / LayoutValidatorZone /
// ZoneElevationOwnership の node --test + e2e/zone-elevation.spec.js)。ADR-170 が Accepted になり満期=ADR-170 が
// 発火するので、残る 3 goal の満期は S2 (GONE:…placement.js::SOLID の grounded 行) / S3 (GREP:…zone.js::zoneOverlaps) へ
// 張り替えた (どれも機械可読 — G3 は動かない)。
// 2026-11-07: 41 → 39。ADR-170 S2 (床の入れ替え) で ASceneWithNoDistrictBlocksNothing と
// BelongingSurvivesLeavingTheDistrict が support-verified へ (zone / placement / PosePolicyOwnership の node --test +
// e2e/smoke.spec.js・e2e/zone-elevation.spec.js)。満期 GONE:…placement.js::SOLID の grounded 行が発火し、DEF-076 も
// 同じコミットで決着。新しい goal AFloorThatArrivesLaterMovesNothing は証拠つきで起こしたので分子に入らない。
// 2026-11-09: 39 → 38。ADR-170 S3 で OverlapAcrossOwnersGoesToNegotiation が support-verified へ (zone /
// ZoneOwnershipController / ZoneOverlapOwnership / ZoneOwner の node --test + e2e/zone-elevation.spec.js)。満期
// GREP:…zone.js::zoneOverlaps が発火。goal の文言は S3 で改訂した D2 に合わせた (議題化は DEF-078 — 登録簿の義務)。
// 2026-11-12: 38 → 41。ADR-172 (Proposed) の木の 3 goal (問うていない段の kind / 出どころの行が
// 全体を分ける / リスクはエンジンが決める)。起票と同時に吊ったので証拠はまだ未来形で、3 つとも
// 満期を GREP で書いた support-exploring — ADR-172 の実装で 3 つとも solution へ昇格し 38 に戻る。
// 2026-11-15: 41 → 38。ADR-172 を実装し、3 goal とも support-verified へ (test_stages.py / 契約パッケージ /
// stub / GraspLadderMath.test.js / e2e のスタブのレーン)。
// 2026-11-21: 38 → 42。ADR-173 (Proposed — 判定は予測であり実機の試行で採点される) の木の 4 goal
// (記録は判定を焼かない / 失敗は段を名指す / 突き合わせはいまのエンジンで導出 / 試さない棄却は宣言)。
// 満期はどれも core/tests/test_field_trials.py の PATH / GREP で機械可読 — G3 は動かない。段 G-10 の実装で 38 に戻る。
// 2026-11-30: 42 → 47。ADR-173 D7 (保持を信号から 3 値で導出) の goal 1 つと、ADR-174 (Proposed — 保持の実効値を
// 軸を分ける試行から同定する) の木の 4 goal。満期はどれも PATH (test_field_trials.py / test_hold_identification.py)
// で機械可読 — G3 は動かない。段 G-10 で 5 つ、G-11 で 4 つ減る。
// 2026-11-30: 47 → 48。ADR-175 (Accepted — アイデアは使う側に置く) で ADR-146 の木の
// TheIdeaAxisTakesPrecedenceOverBeingUniqueAndCheap (exploring) を退役して −1、ADR-175 の木の
// 2 goal (両側のアイデアの源は 1 つ — DEF-039 と同じ番地 / 確率の判定は決定事実 — PATH) で +2。
// 2026-12-05: 48 → 64。ADR-178 (Proposed — 処理能力は配置が描く旋回角から見積もる) の木の 16 goal
// (段 3 / 論理の決定 7 / 計算機の決定 2 / 判断待ち 2 / 受け入れた崩れ 2)。起票と同時に吊ったので証拠は未来形。
// 満期はどれも機械可読 — 12 個は PATH (src/domain/throughputEstimate.test.js・src/view/ThroughputEstimateMath.test.js)、
// 2 個は GREP schema/layout-1.2.schema.json::ADR-178、判断待ち 2 個と崩れ 1 個は ADR-178 本文の GREP
// (当事者の回答・3 点目の実測を本文に書いた日に発火) — G3 は動かない。段 S1〜S3 の実装で 50 前後へ戻る。
// 2026-12-06: 64 → 63。ADR-178 の判断待ち 2 つ (実測の機種とカメラ構成 / 90° 未満の扱い) が当事者の返事で
// 決着し木から消えて −2、D8 (行の機種条件は機種カタログの id — 満期 GREP src/domain/robotModel.js::UR20) で +1。
// 2026-12-06: 63 → 74。ADR-179 (Proposed — ロボットは自分がどの腕かを言う) の木の 11 goal (段 3 / 決定 7 /
// 判断待ち 1)。満期はどれも機械可読 — スキーマ・robotModel.test.js・AddMenu.jsx・realisticRobotAsset.js の GREP、
// 未作成の検査とフィクスチャの PATH、判断待ちは ADR-179 本文の GREP — G3 は動かない。段 S1〜S3 で 64 前後へ戻る。
// 2026-12-06: 74 → 73。ADR-179 の判断待ち (欄の無い文書の読み方) が当事者の返事で決着し木から消えた。
// 2026-12-06: 73 → 70。ADR-179 S1 で StageS1・D3・D5 の 3 goal が solution へ (robotModel.test.js の行ごとの帯と UR20 の公表 DH /
// UR20 の FK・IK 準拠フィクスチャ)。ADR-178 D8 の満期は機種 id の追加ではなく見積の単体テストへ張り替えた (id が入った
// だけでは「行が UR20 にだけ引かれる」は示されない)。
// 2026-12-06: 70 → 71。ADR-179 D6 の改訂 (当事者: UR20 の写実はプリミティブで組む) で段 S4 の goal が 1 つ増えた (満期 PATH
// public/robot/ur20_primitive_visual.urdf)。DEF-085 は残しではなく予定の段になり、登録簿と木から消えた。
// 2026-12-07: 71 → 67。ADR-179 S2 の実装で段 S2 と決定 D1・D2・D4 の 4 個が solution に昇格した (満期 GREP の発火による)。
// 2026-12-09: 67 → 65。ADR-179 S3 の実装で段 S3 と決定 D7 の 2 個が solution に昇格した (満期 GREP は一覧を表から作ったので発火しない形だった — 証拠ノードに置き換え)。
// 2026-12-10: 65 → 54。ADR-178 S1 の実装で段 S1・決定 D1/D3/D4/D5/D6/D7/D8・計算機の D3/D4・受け入れた崩れ (方位で J1 を代える) の 11 個が solution に昇格した (満期 PATH:src/domain/throughputEstimate.test.js の発火による)。崩れの goal には、残る形の仮説を満期 PATH (S3 の表示のテスト) つきで置き直した。
// 2026-12-10: 54 → 52。ADR-179 S4 の実装で段 S4 と決定 D6 の 2 個が solution に昇格した (満期 PATH:public/robot/ur20_primitive_visual.urdf と GREP:realisticRobotAsset.js::UR20 の発火による)。
// 2026-12-10: 52 → 50。ADR-178 S2 の実装で段 S2 と決定 D2 の 2 個が solution に昇格した (搬送の単体テスト・往復テスト・e2e を証拠ノードに置いた)。
// 2026-12-11: 50 → 49。ADR-178 S3a の実装で段 S3 の goal が solution に昇格した (表示の純粋関数のテスト・コントローラのテスト・e2e を証拠ノードに置いた)。S3b (3D の弧) は満期 GREP つきの証拠予定として残し、方位で J1 を代える仮説の満期も S3b へ移した (S3a のパネルは J1 と並べないので問えない)。
// 2026-12-12: 49 → 61。ADR-181 (Proposed・起票のみ — 判断は決着済みで、着手は段ごとの俯瞰の合意を待つ) の段 4 個と決定 8 個が support-exploring で入った。12 個とも機械可読な満期 (スキーマの語・導出の語・ADR-181 の Accepted) を持つので PROSE_DEBT_BASELINE は動かない。段の実装で solution に昇格するたびに下げる。
// 2026-12-12 (同日・S1): 61 → 57。ADR-181 S1 の実装で段 S1 と決定 D1・D2・D3 の 4 個が solution に昇格した (語の単体テスト・往復テスト・語の表の照合・e2e)。
// 2026-12-12 (同日・S2): 57 → 55。ADR-181 S2 の実装で段 S2 と決定 D4 の 2 個が solution に昇格した (搬送の工程の単体テスト・往復テスト・e2e)。
// 2026-12-13 (S3): 55 → 52。ADR-181 S3 の実装で段 S3 と決定 D5・D7 の 3 個が solution に昇格した (名前の表の単体テスト・組で引いた見積の回帰・e2e)。D6 は退役 (S4) を待つので残す。
// 2026-12-13 (S4): 52 → 49。ADR-181 S4 の実装で段 S4 と決定 D6 (task の退役)・D8 (契約と core/ に差分 0 行) の 3 個が solution に昇格した。ADR-181 の未支持 goal は 0。
const DEBT_BASELINE = 49

/**
 * G3 — 満期 trigger を持たない exploring goal の個数 (実測値)。
 *
 * 0 にできない理由を宣言しておく: 決着させる検査が**まだ設計されていない**ことがある。
 * 「何が決着させるか」を名指しできても、それが repo 内のどの番地に現れるかは
 * 決まっていない段階が実在する。嘘の trigger を書くより、書けないことを数える。
 */
// 2026-08-14: 上と同じ 1 件。決着した goal の assumption は散文満期だったので分子も下がる。
// 2026-08-14 (同日 3 度目): ADR-128 の決着 2 件のうち、ADR-119 側の assumption は
// 散文満期だったので 25 → 24。ADR-127 側は機械可読な満期を持っていたので分子には
// もともと乗っておらず、ここは 1 しか下がらない。
// 2026-09-22: 24 → 26。ADR-148 の DisposalCountWouldNeedARendererLevelProbe は
// 機械可読な満期を使い切った (発火・決着済みではなく、前提条件だけが成立) ので、
// 次の判断先 (DEF-042 — 番号未定の ADR が起票されるまで trigger を書けない) へ
// 散文のまま引き継ぎ、分子に残る (+1)。ADR-149 自身の
// TheFiredADR148TriggerIsRegisteredNotSilentlyDropped も同じ理由で機械可読な
// 満期を持てない (+1)。もう一方の新規 exploring goal
// (AFailedLoadIsShownAndRolledBackRatherThanSilent) は
// PATH:e2e/robot-appearance-failure.spec.js を持つので分子には乗らない。
// 2026-09-30: 26 → 24。ADR-121 の PureLayerTestWillSettleIt / SchemaCensusWillSettleIt は
// 散文満期だった (番地を書けていなかった) ので、実装で決着して分子から 2 つ抜けた。
// 3 つ目 (KeyAbsenceTestWillSettleIt) は GREP 満期を持っていたので分子には乗っていない。
// 2026-10-24: 24 → 5。棚卸しで 10 個は決着済みとして抜け (上の DEBT_BASELINE のコメント)、9 個に番地を書いた:
// ADR-114 (GREP IdentityContainment.test.js)・ADR-122 ×3 (GREP app.py /pickable、PATH 中立スキーマ)・
// profit-growth ×5 (GREP DocBuilder / IntakeAssist、GONE 探索記録の <記入>、ADR-091)。残る 5 個は
// 番地を書けないことを宣言する: ADR-081 の 3 個 (InterDomainDual / ForecastActualDual / SweetSpotProposeLane —
// 実運用データの入手が前提で、それが repo のどこに現れるか決まっていない) と ADR-148 / ADR-149 の
// DEF-042 系 2 個 (判断先が番号未定の ADR — 満期=ADR-NNN と書けない)。
const PROSE_DEBT_BASELINE = 5

const errors = []

// ── .gsn の素朴なパース (字下げベース) ───────────────────────────────────────

/**
 * @returns {{file: string, ident: string, line: number, labels: string[],
 *            assumptions: {ident: string, summary: string}[]}[]}
 *   goal ノードのうち support ラベルを持つものだけ。
 */
function collectDeclaredUnsupported() {
  const out = []
  if (!existsSync(GSN_DIR)) return out

  for (const file of readdirSync(GSN_DIR).filter(f => f.endsWith('.gsn')).sort()) {
    const lines = readFileSync(join(GSN_DIR, file), 'utf8').split('\n')
    /** @type {{ident: string, indent: number, line: number, labels: string[], assumptions: any[]}|null} */
    let current = null
    /** @type {{indent: number, summary: string}|null} */
    let pendingAssumption = null

    const flush = () => {
      if (current) {
        const support = current.labels.filter(l => l.startsWith('support-'))
        for (const l of support) {
          if (!SUPPORT_LABELS.has(l)) {
            errors.push(
              `G2 DEBT: docs/gsn/${file}:${current.line} の goal ${current.ident} が未宣言の ` +
              `support ラベル "${l}" を持っている。\n` +
              '    SUPPORT_LABELS に種と**符号** (supported / unsupported) を宣言すること — ' +
              'prefix は符号を持たない。\n' +
              '    実際 support-verified は「支えが在る」= 逆の意味で、prefix で数えた初版は ' +
              '30 を 57 と報告した。')
          }
        }
        if (support.some(l => SUPPORT_LABELS.get(l) === 'unsupported')) {
          out.push({ file: `docs/gsn/${file}`, ...current })
        }
      }
      current = null
    }

    lines.forEach((raw, i) => {
      const indent = raw.length - raw.trimStart().length
      const text = raw.trim()
      const node = /^(goal|strategy|solution|context|assumption|justification)\s+(\S+)/.exec(text)

      if (node) {
        const [, kind, ident] = node
        if (kind === 'goal') {
          flush()
          current = { ident, indent, line: i + 1, labels: [], assumptions: [] }
          pendingAssumption = null
          return
        }
        // goal より深い assumption はその goal の子。同じか浅ければ goal は閉じる。
        if (current && indent <= current.indent) flush()
        pendingAssumption = (kind === 'assumption' && current)
          ? { ident, indent, summary: '' }
          : null
        if (pendingAssumption) current.assumptions.push(pendingAssumption)
        return
      }

      if (!current) return
      const labels = /^labels\s+(.*)$/.exec(text)
      if (labels && !pendingAssumption) {
        current.labels.push(...labels[1].split(',').map(s => s.trim()))
        return
      }
      const summary = summaryText(text)
      if (summary !== null && pendingAssumption) pendingAssumption.summary += summary
    })
    flush()
  }
  return out
}

// ── 実行 ─────────────────────────────────────────────────────────────────────

const statuses = adrStatuses(ADR_DIR)

// ── G1 POPULATION ────────────────────────────────────────────────────────────

const trees = existsSync(GSN_DIR)
  ? readdirSync(GSN_DIR).filter(f => f.endsWith('.gsn'))
  : []
if (trees.length === 0) {
  errors.push('G1 POPULATION: docs/gsn に .gsn が 1 本も無い — 走査に失敗している (0 は達成ではない)。')
}

const adrFiles = readdirSync(ADR_DIR).filter(f => /^ADR-\d{3}.*\.md$/.test(f)).sort()
for (const file of adrFiles) {
  const id = file.slice(0, 7)
  const num = Number(id.slice(4))
  const slug = `adr-${id.slice(4)}-`
  const hasTree = trees.some(t => t.startsWith(slug))

  if (hasTree) {
    if (DECLARED_TREELESS.has(id)) {
      errors.push(
        `G1 POPULATION: ${id} は DECLARED_TREELESS に宣言されているのに木が在る。\n` +
        '    宣言が実物より古い — 行を消すこと (ADR-103 — 退役の腐敗は緑を出す)。')
    }
    continue
  }
  if (num >= TREE_REQUIRED_FROM) {
    errors.push(
      `G1 POPULATION: ${id} に \`.gsn\` が無い。ADR-${TREE_REQUIRED_FROM} 以降は必須 (ADR-126)。\n` +
      `    docs/gsn/${slug}<slug>.gsn を同じ PR で起こすこと。\n` +
      '    .claude/skills/adr/SKILL.md §GSN 併設 が「無条件」と既に宣言しているが、\n' +
      '    **それを問う機械が無かった** — 規律が在ることと、守られたかを数える場所が\n' +
      '    在ることは別の事実である (ADR-115 と同じ形)。')
  }
}

for (const id of DECLARED_TREELESS.keys()) {
  if (!statuses.has(id)) {
    errors.push(`G1 POPULATION: DECLARED_TREELESS の ${id} が docs/adr に無い。`)
  }
}

// ── G2 DEBT / G3 REACH / G4 EXPIRY ───────────────────────────────────────────

const unsupported = collectDeclaredUnsupported()

if (unsupported.length !== DEBT_BASELINE) {
  const dir = unsupported.length > DEBT_BASELINE ? '増えた' : '減った'
  const byFile = new Map()
  for (const g of unsupported) byFile.set(g.file, (byFile.get(g.file) ?? 0) + 1)
  errors.push(
    `G2 DEBT: 宣言された未支持 goal が ${unsupported.length} 個 (baseline ${DEBT_BASELINE} から ${dir})。\n` +
    (unsupported.length > DEBT_BASELINE
      ? '    証拠の無い主張が増えた。正当なら baseline を上げ、理由をこの定数の docstring に書くこと。\n'
      : '    証拠が付いたなら baseline をこの実測値へ下げること。下回りも落とすのは、\n' +
        '    baseline が古いままだと「今いくつ未支持か」が再び記憶の中の数になるから (ADR-103)。\n') +
    [...byFile.entries()].sort((a, b) => b[1] - a[1]).slice(0, 8)
      .map(([f, n]) => `      ${String(n).padStart(3)}  ${f}`).join('\n') + '\n')
}

const exploring = unsupported.filter(g => g.labels.includes('support-exploring'))
const proseOnly = exploring.filter(g => !g.assumptions.some(a => hasExpiryTrigger(a.summary)))

if (proseOnly.length !== PROSE_DEBT_BASELINE) {
  const dir = proseOnly.length > PROSE_DEBT_BASELINE ? '増えた' : '減った'
  errors.push(
    `G3 REACH: 満期 trigger を持たない exploring goal が ${proseOnly.length} 個 ` +
    `(baseline ${PROSE_DEBT_BASELINE} から ${dir})。\n` +
    '    決着させる検査の**番地**が分かるなら、assumption の summary に書くこと:\n' +
    TRIGGER_HELP +
    '    書けない (検査がまだ設計されていない) なら baseline を動かし、理由を宣言すること。\n' +
    '    数えなければ「満期を機械が読む」は goal ごとに静かに空洞化する (原則 #31)。\n')
}

for (const g of exploring) {
  for (const a of g.assumptions) {
    for (const t of evaluateTriggers(a.summary, { root: ROOT, statuses })) {
      if (t.broken) {
        errors.push(
          `G4 EXPIRY: ${g.file} の goal ${g.ident} (assumption ${a.ident}) の満期 trigger ` +
          `(${t.kind}) が壊れている — ${t.broken}。\n` +
          '    満期が来ないのではなく、満期を判定する場所が消えている。張り替えること。')
        continue
      }
      if (t.fired) {
        errors.push(
          `G4 EXPIRY: ${g.file}:${g.line} の goal ${g.ident} は満期を迎えている — ` +
          `${t.kind}:${t.what}。\n` +
          '    名指しした検査が実在するようになった。**exploring を solution へ昇格させる**\n' +
          '    (証拠が在るのに support-exploring のままだと、論証木は実際より弱く見える —\n' +
          '    退役の腐敗の鏡像で、こちらは*過少申告*として緑を出す)。')
      }
    }
  }
}

// ── G5 ATTRIBUTION (ADR-153) ─────────────────────────────────────────────────

// 帰属の読み手は scripts/gsn-attribution.mjs ただ 1 箇所 (ADR-154 — 登録簿 Q8 と共有)。

const hungTrees = collectHungTrees()
const adrTrees = trees.filter(t => /^adr-\d{3}-/.test(t)).sort()
if (!trees.includes(BUSINESS_TREE)) {
  errors.push(`G5 ATTRIBUTION: docs/gsn/${BUSINESS_TREE} が無い — 投資を帰属させる先が消えている。`)
}
const unhung = adrTrees.filter(t => !hungTrees.has(t))
const doubleHung = adrTrees.filter(t => (hungTrees.get(t) ?? 0) > 1)
if (unhung.length > 0) {
  errors.push(
    `G5 ATTRIBUTION: 事業木に吊られていない木が ${unhung.length} 本 — 事業的な goal が無いまま実行された投資。\n` +
    '    docs/gsn/profit-growth.gsn の、この木が動かす項 (ProfitFormula のどれか) の goal の下に\n' +
    '    solution を 1 つ足し、artifacts に木のパスを書くこと。ADR が Proposed でも吊ってよい\n' +
    '    (solution は goal を増やさない — 木の側の state が成熟度を持つ)。\n' +
    unhung.map(t => `      docs/gsn/${t}`).join('\n') + '\n')
}
if (doubleHung.length > 0) {
  errors.push(
    `G5 ATTRIBUTION: 事業木に 2 回以上吊られた木が ${doubleHung.length} 本 — 寄与の二重計上。\n` +
    '    主たる寄与先 1 つに吊り、副次的な寄与は木の側の context に書くこと (ByRevenueAndCost の規約)。\n' +
    doubleHung.map(t => `      docs/gsn/${t} (${hungTrees.get(t)} 回)`).join('\n') + '\n')
}

// ── G6 CATEGORY (ADR-153 D5) ─────────────────────────────────────────────────

const { sites, terms: businessTerms, kinds: businessKinds } = collectHangSites()
const categoryErrors = []
for (const tree of adrTrees) {
  const labels = topGoalLabels(tree)
  const term = TAG(labels, 'term-')
  const change = TAG(labels, 'change-')
  const where = `docs/gsn/${tree}`
  if (term.length !== 1 || change.length !== 1) {
    categoryErrors.push(`${where}: top goal が term-* を ${term.length} 個・change-* を ${change.length} 個持つ (それぞれちょうど 1 個)`)
    continue
  }
  if (!businessTerms.has(term[0])) {
    categoryErrors.push(`${where}: term-${term[0]} は事業木に無い項 (未宣言の種を既定で通さない)`)
    continue
  }
  if (!businessKinds.has(change[0])) {
    categoryErrors.push(`${where}: change-${change[0]} はどの項も受け入れていない種類 (事業木の admits- に無い)`)
    continue
  }
  const site = sites.get(tree)
  if (!site) continue // 未接続は G5 が数える
  if (site.term.length !== 1) {
    categoryErrors.push(`${where}: 吊り先 ${site.goal} から項が 1 つに決まらない (祖先の term- = [${site.term}])`)
    continue
  }
  if (site.term[0] !== term[0]) {
    categoryErrors.push(`${where}: 木は term-${term[0]} を名乗るが、吊り先 ${site.goal} の項は term-${site.term[0]}`)
  }
  if (!site.admits.includes(change[0])) {
    categoryErrors.push(`${where}: change-${change[0]} を吊り先 ${site.goal} は受け入れない (admits: ${site.admits.join(' / ') || 'なし'})`)
  }
}
if (categoryErrors.length > 0) {
  errors.push(
    `G6 CATEGORY: 吊り先と木の申告が食い違う木が ${categoryErrors.length} 本。\n` +
    '    どちらかの判断が誤っている — 吊り先を移すか、木の term-/change- を直すか、\n' +
    '    事業木の goal の admits- を広げるか (広げるなら理由をその goal の summary に書く)。\n' +
    categoryErrors.map(e => `      ${e}`).join('\n') + '\n')
}

// ── G7 MIGRATION (ADR-177 D6 → ADR-187 D5) ───────────────────────────────────

// 型の正本は .claude/skills/gsn-meta-framework/references/adr-tree-schema.md、検査は gsn_tool.py lint。
// 2026-12-05: ADR-177 起票時に 157・172・177 の 3 本が型に入り、残り 79 本。
// 2026-12-17: ADR-187 D5 — 「触ったときに移す」では触らない木が移らないので、移っていない 79 本に
// `frozen` (凍結 — 読むだけの記録。型の検査と形の警告の対象外) を宣言した。以後、型も凍結も名乗らない
// 木は 0 本でなければならない (新しい木は型で書く)。凍結の本数は増えたら fail、移したら下げる。
const FROZEN_BASELINE = 79
const frozen = adrTrees.filter(t => topGoalLabels(t).includes('frozen'))
const unmigrated = adrTrees.filter(t => !topGoalLabels(t).includes('schema-adr') && !topGoalLabels(t).includes('frozen'))
if (unmigrated.length > 0) {
  errors.push(
    `G7 MIGRATION: 型 schema-adr も凍結 frozen も名乗らない ADR の木が ${unmigrated.length} 本 — ` +
    `${unmigrated.join(', ')}\n` +
    '    新しい木は型で書くこと (references/adr-tree-schema.md — top goal の labels に schema-adr)。\n' +
    '    凍結は ADR-187 の時点で移っていなかった木だけの宣言で、新しい木には使わない。\n')
}
if (frozen.length !== FROZEN_BASELINE) {
  const more = frozen.length > FROZEN_BASELINE
  errors.push(
    `G7 MIGRATION: 凍結した ADR の木が ${frozen.length} 本 (baseline ${FROZEN_BASELINE} から${more ? '増えた' : '減った'})。\n` +
    (more
      ? '    凍結を新しく宣言しない — 触った木は型へ移す (ADR-187 D5)。\n'
      : '    木を型に移したなら、同じ commit で FROZEN_BASELINE を実測値へ下げること。\n'))
}

// ── G8 STATE (ADR-187 D1) ────────────────────────────────────────────────────

const FIX_STATE = process.argv.includes('--fix-state')
const stateDrift = []
let stateFixed = 0
for (const tree of adrTrees) {
  const path = join(GSN_DIR, tree)
  const nodes = readGsn(path)
  const top = topGoal(nodes)
  const adr = `ADR-${tree.slice(4, 7)}`
  const status = statuses.get(adr)
  if (!top || status === undefined) {
    stateDrift.push(`${tree}: ${top ? `${adr} の Status が読めない` : '最上位の goal が無い'}`)
    continue
  }
  let want
  try {
    want = derivedTopState(status, countOpenBranches(nodes))
  } catch (e) {
    stateDrift.push(`${tree}: ${e.message} — scripts/gsn-tree.mjs の TOP_STATE_BY_STATUS に種を宣言すること`)
    continue
  }
  if (top.state === want) continue
  if (FIX_STATE) {
    const lines = readFileSync(path, 'utf8').split('\n')
    // 最上位の goal の節の中 (次の節より前) の state 行を書き換える。無ければ summary の後に足す。
    let i = top.line
    let at = -1
    for (; i < lines.length && !/^\s*(goal|strategy|solution|context|assumption|justification)\s/.test(lines[i]); i++) {
      if (/^state\s/.test(lines[i])) at = i
    }
    if (at >= 0) lines[at] = `state ${want}`
    else lines.splice(lines.findIndex((l, j) => j >= top.line && /^summary\s/.test(l)) + 1, 0, `state ${want}`)
    writeFileSync(path, lines.join('\n'))
    stateFixed++
    continue
  }
  stateDrift.push(`${tree}: state ${top.state || '(無し)'} → ${want} (${adr} ${status.split(/\s/)[0]}・未決の枝 ${countOpenBranches(nodes)})`)
}
if (stateDrift.length > 0) {
  errors.push(
    `G8 STATE: 最上位の state が ADR の Status と未決の枝から導いた値と違う木が ${stateDrift.length} 本\n` +
    stateDrift.map(d => `    · ${d}`).join('\n') + '\n' +
    '    state は手で決めない (ADR-187 D1)。`node scripts/check-gsn-debt.mjs --fix-state` が導いた値を書く。\n' +
    '    導き方: Proposed/Draft → UnderReview、Accepted で未決 0 → Approved・未決あり → ToBeDeveloped、\n' +
    '    Superseded/Deprecated → ToBeReviewed、Rejected → Disapproved。\n' +
    '    未決の枝 = def-NNN / owner-decision / owner-trial / support-exploring / support-unexplored の goal。\n')
}

// ── G9 EVIDENCE (ADR-187 D2) ─────────────────────────────────────────────────

const scopeDrift = ciScopeDrift(ROOT)
if (scopeDrift.length > 0) {
  errors.push(
    `G9 EVIDENCE: CI の範囲の表 (scripts/gsn-tree.mjs CI_SCOPES) が実物と食い違う — ${scopeDrift.join(' / ')}\n` +
    '    テストの走らせ方を変えたなら、同じ commit で表を直すこと。\n')
}
const outsideCi = []
let testEvidence = 0
for (const tree of trees) {
  for (const n of readGsn(join(GSN_DIR, tree))) {
    if (n.kind !== 'solution') continue
    for (const a of n.artifacts) {
      const scope = ciScopeOf(a)
      if (scope === 'not-a-test') continue
      testEvidence++
      if (scope === null) outsideCi.push(`${tree}:${n.line} ${n.ident} → ${a}`)
    }
  }
}
if (outsideCi.length > 0) {
  errors.push(
    `G9 EVIDENCE: CI が走らせないテストを証拠に指す solution が ${outsideCi.length} 件\n` +
    outsideCi.map(d => `    · ${d}`).join('\n') + '\n' +
    `    証拠のテストは CI が毎回走らせる範囲 (${CI_SCOPES.map(s => s.id).join(' / ')}) に置くこと。\n` +
    '    CI で走らせない証拠 (手の実測・実機) は summary に (commit <hash>, <date>) を刻んで、テストのファイルは指さない。\n')
}

// ── G10 TRIAL (ADR-187 D3) ───────────────────────────────────────────────────

// 2026-12-17: ADR-187 — 事業木で実利用を待っていた 3 goal (環境の再現・LINK NETWORK の読みやすさ・
// 載っている物が壊れない) に owner-trial と満期を付けた。
// 2026-12-21: PR #522 — ADR-190 (タブが邪魔か) と ADR-194 (パネルを見ながら足すか) の折り合いを、使って確かめる
// 実利用待ちにした (accepted-break には満期も一覧も無い)。
// 2026-12-24: ADR-200 — 要件パネルの見出しを指で引く操作を、本物のスマホで確かめる待ちを 1 つ足した。
// 2026-12-24: ADR-202 — 文書入力の欄がスマホのキーボードに隠れないかを確かめる待ちを 1 つ足した。
// 2026-12-25: 上の 2 つは当事者が実機で確かめて決着した (7 → 5)。
// 2026-12-26: ADR-213 — 測定をスマホで試す待ちを 1 つ足した (ADR-212 D1 の stage-trial)。
// 2026-12-26: ADR-214 — 置き先と置く姿勢をスマホで試す待ちを 1 つ足した。
// 2026-12-26: ADR-216 — 続けて測る道具と拡大鏡をスマホで試す待ちを 1 つ足した。
// 2026-12-26: ADR-217 — STEP ファイルをスマホで取り込む待ちを 1 つ足した (同じ D1 の stage-trial)。
// 2026-12-26: ADR-219 — 見ている組に決める操作をスマホで試す待ちを 1 つ足した (同じ D1 の stage-trial)。
// 2026-12-26: 当事者が ADR-217 をスマホで試し、待ちが 1 つ決着した (10 → 9)。
// 2026-12-26: ADR-220 — 取り込んだ部品の面・エッジ・円をスマホで測る待ちを 1 つ足した。
// 2026-12-26: ADR-221 — サイクルの再生をスマホで見る待ちを 1 つ足した (同じ D1 の stage-trial)。
// 2026-12-26: ADR-222 — 上げる高さをスマホで決める待ちを 1 つ足した (同じ D1 の stage-trial)。
// 2026-12-26: 当事者が ADR-213・216・220 の測定をスマホで試し、待ちが 3 つ決着した (12 → 9)。
// 2026-12-27: ADR-223 — 腕が大きく回らないことをスマホで見る待ちを 1 つ足した (同じ D1 の stage-trial)。
// 2026-12-27: ADR-224 — 腕が裏返らないことをスマホで見る待ちを 1 つ足した (同じ D1 の stage-trial)。
// 2026-12-27: 当事者がまとめて試すひな形をスマホで通し、ADR-214・219・221〜224 の待ちが決着した (11 → 5)。
// 2026-12-29: 当事者の答えで ADR-097 (載り方) と ADR-194 (足したい場面) の待ちが決着した (5 → 3)。
// 2026-12-29: ADR-225 — 載り方をスマホで読む待ちを、事業木から ADR-225 の木へ移した (3 のまま)。
// 2026-12-29: ADR-226 — KPI の図をスマホで見る待ちを 1 つ足した (同じ D1 の stage-trial)。
// 2026-12-30: 当事者が ADR-225 の載り方をスマホで見て、待ちが 1 つ決着した (4 → 3)。
// 2026-12-31: 当事者が ADR-226 の図をスマホで見て、待ちが 1 つ決着した (3 → 2)。
// 2026-12-31: ADR-254 — 結果の記録と一覧をスマホで試す待ちを 1 つ足した (2 → 3)。
// 2026-12-31: ADR-255 — 関節の図をスマホで見る待ちを 1 つ足した (同じ D1 の stage-trial、3 → 4)。
// 2026-12-31: 当事者が ADR-215 の D7 (答えのまとまりと値の鍵) をスマホで試し、待ちが 1 つ決着した (5 → 4)。
// 2026-12-31: 当事者が ADR-254 の記録をスマホで試して待ちが 1 つ決着し、ADR-257 (似た案件) の待ちを 1 つ足した (4 のまま)。
// 2026-12-31: 当事者が ADR-255 の図をスマホで見て、待ちが 1 つ決着した (4 → 3)。
// 2026-12-31: ADR-259 — 別の道具の返事をスマホで読む待ちを 1 つ足した (3 → 4)。
// 2026-12-31: ADR-262 — すき間の検査をスマホで足す待ちを 1 つ足した (4 → 5)。
// 2027-01-01: ADR-263 — AI が残した案をスマホで比べる待ちを 1 つ足した (5 → 6)。
// 2027-01-01: ADR-264 — 箱の見た目をスマホで見る待ちを 1 つ足した (6 → 7)。
// 2027-01-02: ADR-267 — 合うハンドを AI に聞く待ちを 1 つ足した (7 → 8)。ADR-263 の試しと同じ機会なので、満期も同じ日。
// 2027-01-02: ADR-270・271 — 置いてよい範囲とトレーの実測をスマホで試す待ちを 1 つずつ足した (8 → 10)。
// 2027-01-02: ADR-272 — 未解決の数をスマホで読む待ちを 1 つ足した (10 → 11)。
// 2027-01-02: ADR-273 — 通る案をスマホで見比べる待ちを 1 つ足した (11 → 12)。
// 2027-01-02: ADR-274 — ハンドをスマホで替える待ちを 1 つ足した (12 → 13)。Unresolved (01-24) と同じ見本で続けて試せる。
// 2027-01-02: ADR-275 — 一覧のフランジをスマホで読む待ちを 1 つ足した (13 → 14)。ADR-274 の試しの続きに読める。
const OWNER_TRIAL_BASELINE = 14
const trials = []
for (const tree of trees) {
  for (const n of readGsn(join(GSN_DIR, tree))) {
    if (n.kind === 'goal' && n.labels.includes('owner-trial')) trials.push({ tree, n })
  }
}
if (trials.length !== OWNER_TRIAL_BASELINE) {
  const more = trials.length > OWNER_TRIAL_BASELINE
  errors.push(
    `G10 TRIAL: 当事者の実利用待ち (owner-trial) が ${trials.length} 個 (baseline ${OWNER_TRIAL_BASELINE} から${more ? '増えた' : '減った'})。\n` +
    (more
      ? '    待ちを足したなら、同じ commit で OWNER_TRIAL_BASELINE を上げ、PR の「論証木」節に載せること。\n' +
      '    満期は前の木から写さず、試す機会ごとにそろえる (同じ画面を続けて触れば済む待ちは同じ日、別の機会なら別の日)。\n'
      : '    決着した待ちを外したなら、同じ commit で OWNER_TRIAL_BASELINE を下げること。\n'))
}
const overdue = []
for (const { tree, n } of trials) {
  const notes = n.children.filter(c => c.kind === 'assumption' || c.kind === 'context')
  const dates = notes.map(c => evaluateDate(c.summary)).filter(Boolean)
  if (dates.length !== 1) {
    errors.push(`G10 TRIAL: ${tree}:${n.line} ${n.ident} の満期 (満期=DATE:YYYY-MM-DD) が ${dates.length} 個 — ちょうど 1 個書くこと。\n`)
  } else if (dates[0].broken) {
    errors.push(`G10 TRIAL: ${tree}:${n.line} ${n.ident} の満期が壊れている — ${dates[0].broken}\n`)
  } else if (dates[0].due) {
    overdue.push(`${tree}:${n.line} ${n.ident} (満期 ${dates[0].what}) — 「${n.summary.slice(0, 60)}…」`)
  }
}
// 判断待ちの満期も同じく「もう一度知らせる日」 (lint が 1 つ在ることを問う)。数えるのは実利用待ちだけ。
for (const tree of trees) {
  for (const n of readGsn(join(GSN_DIR, tree))) {
    if (n.kind !== 'goal' || !n.labels.includes('owner-decision')) continue
    const due = n.children.map(c => evaluateDate(c.summary)).find(Boolean)
    if (due?.due) overdue.push(`${tree}:${n.line} ${n.ident} (判断待ち・満期 ${due.what}) — 「${n.summary.slice(0, 60)}…」`)
  }
}

// ── 出力 ─────────────────────────────────────────────────────────────────────

if (FIX_STATE) console.error(`check-gsn-debt --fix-state: ${stateFixed} 本の最上位の state を書き換えた`)

if (overdue.length > 0) {
  // 知らせるだけ — gate は落とさない (G10 の注記)。
  console.error(
    `check-gsn-debt: 満期を過ぎた当事者の待ち ${overdue.length} 個 (gate は落とさない — 当事者に聞く)\n` +
    overdue.map(d => `  · ${d}`).join('\n') + '\n' +
    '  成り立ったなら結果を solution に書いて owner-trial を外す。成り立たなければ goal を Disapproved に。\n' +
    '  まだ試せていないなら、理由を書いて満期を延ばす。\n')
}

if (errors.length > 0) {
  console.error(`check-gsn-debt: ${errors.length} 件\n`)
  for (const e of errors) console.error(`  • ${e}\n`)
  process.exit(1)
}

console.error(
  `check-gsn-debt: OK — 木 ${trees.length} 本 / 宣言された未支持 ${unsupported.length} 個 ` +
  `(baseline ${DEBT_BASELINE}) / うち exploring ${exploring.length} 個 · ` +
  `満期が機械可読 ${exploring.length - proseOnly.length} 個・散文のみ ${proseOnly.length} 個 ` +
  `(baseline ${PROSE_DEBT_BASELINE}) / 満期切れ 0 件 / ` +
  `事業木に吊られた木 ${adrTrees.length - unhung.length}/${adrTrees.length} 本 · ` +
  `項と種類が一致 ${adrTrees.length - categoryErrors.length}/${adrTrees.length} 本 ` +
  `(項 ${businessTerms.size} · 種類 ${businessKinds.size}) / ` +
  `型の木 ${adrTrees.length - frozen.length - unmigrated.length}/${adrTrees.length} 本 · 凍結 ${frozen.length} 本 (baseline ${FROZEN_BASELINE}) / ` +
  `最上位の state が導出と一致 ${adrTrees.length}/${adrTrees.length} 本 / ` +
  `テストの証拠 ${testEvidence} 件すべて CI の範囲内 / 実利用待ち ${trials.length} 個 (満期切れ ${overdue.length} — 知らせるだけ)`)
