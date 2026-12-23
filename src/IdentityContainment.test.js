/**
 * IdentityContainment.test.js — 導出規則の複製ガード (§1.1 の機械化)
 *
 * SSOT 違反の多くは **データ**の二重化ではなく **導出規則**の再実装として生まれる。
 * 誰もデータをコピーしていないのに、「この実体はどれか」を決める述語が呼び出し側
 * ごとに 3 行ずつ書き直され、n 箇所に増える。データの重複は grep とレビューで
 * 見えるが、導出の重複は見えない — 各箇所は単体では妥当なローカル判断だから。
 * しかも参照すべき名前付き述語が無ければ、n+1 個目のコピーが常に最小抵抗経路になる。
 *
 * 実例 (ADR-090 §力学(1)): ロボットの同一性を `name === 'robot_base' &&
 * parentId === null` の duck-type で決める規則が 4 箇所に独立実装され、2 台目が
 * 入った瞬間に 4 箇所すべてが同時に壊れる状態にあった。
 *
 * このテストは各「同一性の導出規則」に**唯一の所有モジュール**を割り当て、
 * それ以外の場所で同じ規則が再実装されていないことを検査する。
 *
 * ## 規則を足すとき
 *
 * IDENTITY_RULES に 1 エントリ足す。`match` は *inline での再導出* にだけ当たる形に
 * 保つ (名前付き述語の呼び出しには当たらないこと)。コメントと文字列 CJK 説明文は
 * 除去してから当てるので、散文中の言及では発火しない。
 *
 * 対象外: `*.test.js` (述語に食わせる fixture は規則の再実装ではなくデータ)。
 */

import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { collectSources, stripComments, relPath, repoPath } from './census/sources.js'

/**
 * @typedef {object} IdentityRule
 * @property {string}   name      人が読む規則名
 * @property {string[]} owners    この規則を書いてよい唯一の場所 (repo 相対)
 * @property {string}   use       違反時に案内する正しい呼び出し
 * @property {RegExp[]} all       すべてに当たった行を「規則の再導出」とみなす
 * @property {string}   why       なぜ 1 箇所でなければならないか (エラーメッセージ用)
 * @property {'js'|'all'} [scope] 走査範囲。既定は `js` (従来どおり `.jsx` を見ない)。
 *           `all` を宣言した規則だけが `.jsx` も走査する — 表示層に住む規則
 *           (ドロップダウンの帰属など) は `.jsx` を見なければ空振りするが、
 *           既存規則まで一斉に広げると散文的な一致が増えるので、**広げるのは
 *           規則ごとの宣言**にしてある (境界は推論ではなく宣言 — ADR-102)。
 */

/** @type {IdentityRule[]} */
const IDENTITY_RULES = [
  {
    // ADR-197 D11。「ここは人が通る所か」は、種類が Route で、かつ人が通ると宣言されていること。
    name: '人が通る経路の同一性 (traffic.kind の読み)',
    owners: ['src/domain/traffic.js'],
    use: "routeTrafficOf(line).use  — import from 'src/domain/traffic.js'",
    all: [/traffic\??\.kind/],
    scope: 'all',
    why: '帯を描く所と腕の検査が別々の線を人の通り道と読むと、描かれていない所で止まるか、描かれた所を見落とす',
  },
  {
    // ADR-178 S2。「どの搬送か」は両端の組 (from × to) で決まる。呼び出し側で
    // 組を作り直したり 2 端を === で並べたりすると、同じ組を 2 度宣言できない規則と
    // パネルの行の鍵が別々の定義を持つ。
    name: '搬送の同一性 (from × to の組)',
    owners: ['src/domain/transfer.js'],
    use: "transferKey(t)  — import { transferKey } from 'src/domain/transfer.js'",
    all: [/\.from\}→\$\{[\w.]+\.to\}|\.from\s*===\s*[\w.]+\.from\b.*\.to\s*===\s*[\w.]+\.to\b/],
    scope: 'all',
    why: '搬送の鍵が 2 か所で決まると、重複の拒否とパネルの行・取り消しの対象が別の搬送を指しうる',
  },
  {
    // ADR-170 S1。「この Region はゾーンか」は所属と床の高さ (D5) の母集団を決める。
    // 呼び出し側で placeType === 'Zone' を書き直すと、名前の付いていない Region を
    // ゾーンと数える判定がいつか生まれ、1 実体 1 高さの検査がその Region を見落とす。
    name: 'ゾーンの同一性 (placeType の値比較)',
    owners: ['src/domain/zone.js'],
    use: "isZone(obj) / isZonePlaceType(placeType)  — import from 'src/domain/zone.js'",
    all: [/placeType\s*[!=]==?|[!=]==?\s*[\w.]*placeType/i, /['"`]Zone['"`]|ZONE_PLACE_TYPE/],
    why: 'どれがゾーンかが 2 か所で決まると、所属 (contains) と床の高さの規則 (ADR-170 D5) が別々の母集団を数える',
  },
  {
    name: 'robot_base の同一性 (名前 + 親が null)',
    owners: ['src/domain/robotFrames.js'],
    use: "isRobotBaseFrame(obj)  — import { isRobotBaseFrame } from 'src/domain/robotFrames.js'",
    all: [/ROBOT_BASE_FRAME_NAME|['"`]robot_base['"`]/, /parentId/],
    why: 'ロボットの同一性が複数箇所で決まると、2 台目が入った瞬間にすべてが同時に壊れる (ADR-090 §力学(1))',
  },
  {
    // ADR-090 で同一性を名前から実体 (`robotRole`) へ移した。移した先で同じ
    // 再実装が始まらないよう、値の解釈もドメイン 1 箇所に閉じる。
    name: 'robot TF ロールの解釈 (robotRole の値比較)',
    owners: ['src/domain/robotFrames.js'],
    use: "isRobotBaseFrame(obj) / isRobotTcpFrame(obj) / isRobotRole(v) / resolveRobots(objects)",
    all: [/robotRole/, /===\s*(ROBOT_ROLE\.|['"`](base|tcp)['"`])/],
    why: 'ロール値の解釈が散ると、語彙を増やしたときに更新漏れの箇所が黙って古い判定を続ける (ADR-090 Decision 1)',
  },
  {
    // ADR-151。tcp の変換が「何から測られているか」(= ツールの取付けか、旧形式の
    // base 相対か) は、読み込み時の移行・世界姿勢の合成・把持の宣言・描画の
    // 4 経路が問う。値の比較を呼び出し側で書き直すと、語彙を足した日に 1 経路だけ
    // 旧形式を取付けとして読み続け、黙ってずれた TCP を探索へ送る。
    name: 'tcp の取付けの解釈 (mountedOn の値比較)',
    owners: ['src/domain/robotFrames.js'],
    use: "isFlangeMountedTcp(obj) / isLegacyBaseRelativeTcp(obj) / isTcpMountedOn(v)  — import from 'src/domain/robotFrames.js'",
    all: [/mountedOn/, /[!=]==\s*(TCP_MOUNTED_ON\.|['"`]flange['"`])/],
    why: '取付けの判定が散ると、旧形式の base 相対の値を取付けとして読む経路が 1 つ残り、ツール先端ではない点へ IK を解く (ADR-151 の欠陥の再演)',
  },
  {
    // ADR-168 D2。見る人 (相対の前後左右の基準) は frameRole の値で決まる。
    // 値の比較を呼び出し側で書き直すと、役割を足した日に 1 経路だけ旧い判定を続け、
    // 見る人でないフレームから「左」を測るか、見る人を落とす。
    name: '見る人の同一性 (frameRole の値比較)',
    owners: ['src/domain/viewerFrame.js'],
    use: "isViewerFrame(obj) / isFrameRole(v) / viewerFrameGap(entity)  — import from 'src/domain/viewerFrame.js'",
    all: [/frameRole/, /[!=]==\s*(FRAME_ROLE\.|['"`]viewer['"`])/],
    why: '見る人の判定が散ると、前後左右を測る基準が経路ごとに食い違う (ADR-168 D2)',
  },
  {
    // ADR-184 D2。関係が物をどんな形として読むか (Solid は箱、台座は原点の 1 点、他は無し)
    // は 1 か所で決まる。提案と状態の読みがそれぞれ形の式を持つと、提案どおり受けた主張が
    // 「不一致」と読まれうる (ADR-184 力学 3 — 以前は 2 か所に同じ式があった)。
    name: '関係の物の形 (body の size を寸法から組む)',
    owners: ['src/domain/relationBody.js'],
    use: "relationBodyOf(entity) / relationFootprintOf(entity)  — import from 'src/domain/relationBody.js'",
    all: [/\bsize:\s*sizeOfCorners\(/],
    why: '形の読みが散ると、差し出した関係と状態の読みが別の形を見る (ADR-184 D2)',
  },
  {
    // ADR-168 S2-2。持ち主のいない旧主張は (subject, of, cell) で 1 つに決まる
    // (旧語 `was` は同一性に入らない)。鍵を呼び出し側で組み直すと、引き取りと重複除去が
    // 別の同一性を使い、引き取ったものが残るか、別物を消す。
    name: '持ち主のいない旧主張の同一性 (subject + of + cell)',
    owners: ['src/layout/LegacyRelations.js'],
    use: "unclaimedKey(u) / isSameUnclaimed(a, b)  — import from 'src/layout/LegacyRelations.js'",
    all: [/\.subject\b/, /\.of\b/, /\.cell\b/],
    why: '同一性が 2 つあると、引き取りと重複除去が別の旧主張を指す (ADR-168 S2-2)',
  },
  {
    // ADR-183 D5。閉じた提案は (subject, partner, cell) で 1 つに決まる。鍵を呼び出し側で
    // 組み直すと、覚える側と出さない側が別の同一性を使い、閉じた提案がまた出るか、別の提案を黙らせる。
    name: '閉じた提案の同一性 (subjectRef + partnerRef + cell)',
    owners: ['src/service/OfferChoice.js'],
    use: "dismissalKey(offer) / DismissalMemory  — import from 'src/service/OfferChoice.js'",
    all: [/\.subjectRef\b/, /\.partnerRef\b/, /\.cell\b/],
    why: '同一性が 2 つあると、閉じた提案がまた出るか、閉じていない提案が出なくなる (ADR-183 D5)',
  },
  {
    // ADR-094 §波及 が先行 PR として名指しした未移行分。ADR-090 が robot_base に対して
    // 閉じた欠陥 (同一性を呼び出し側で再導出する) が、Origin CF では 16 箇所 / 10 ファイルに
    // 残っていた。robot 規則と違い `all` が 1 本なのは、この名前には**正当な住所が
    // ちょうど一つ**しか無いため — 生成の種名も判定規則も同じ ORIGIN_FRAME_NAME に
    // 集約したので、src/ の他のどこかにリテラルが現れること自体が再導出のサイン。
    // 散文中の 'Origin frame cannot be…' 等はクォートが隣接しないので当たらない。
    name: 'Origin CF の同一性 (Solid の body frame の名前)',
    owners: ['src/domain/originFrame.js'],
    use: "isOriginFrame(obj) / findOriginFrame(objects, parentId) / ORIGIN_FRAME_NAME  — import from 'src/domain/originFrame.js'",
    all: [/['"`]Origin['"`]/],
    why: 'body frame の判定が散ると、Origin の扱いを一つ変えるたび 16 箇所を同時に直す必要が生まれ、漏れた箇所は黙って古い規則で編集ロックを外す (ADR-037 §4 / ADR-094 §波及)',
  },
  {
    // ADR-104 D2。所有者の **0 は 2 種類ある** — 宣言済みの 0 (正当) と未宣言の 0
    // (「本当にいない」「名乗り忘れ」「チキンレース」が潰れたもの)。値としては
    // どちらも「actor 名が無い」に見えるので、比較を呼び出し側で書き直すと、
    // いつか片方だけを見た判定が生まれる。それは落ちずに *片方の 0 を黙って
    // もう片方として扱う* ので、原則 #31 が名指しする「0 は状態に見えない」形。
    name: '所有者の 2 種類の 0 (未宣言 / 宣言済みの none)',
    owners: ['src/context/Ownership.js'],
    use: "isOwnerUndeclared(owner) / isOwnerlessDeclared(owner)  — import from 'src/context/Ownership.js'",
    all: [/owner/i, /[!=]==\s*(undefined|OWNER_NONE_DECLARED|['"`]none['"`])/],
    why: '未宣言の 0 と宣言済みの 0 を取り違えると、「誰も名乗っていない」が「誰のものでもない」として直接編集可になり、他人の主張が黙って書き換わる (ADR-104 D2)',
  },
  {
    // ADR-104 D3。「鍵を持っているか」の判定は権限そのもの。呼び出し側で
    // keys.has(owner) を書き直すと判定は複製できるが、**理由**は複製されない —
    // 無効フラグとその理由は同じ述語の返り値から来る必要がある (原則 #11)。
    name: '編集権限の判定 (鍵 × 所有者)',
    // 2 箇所あるのは階層が違うため: 鍵集合の素の所属判定は Keyring が持ち、
    // それを「編集できるか + 理由」へ翻訳するのは Ownership が持つ。
    owners: ['src/context/Ownership.js', 'src/context/Keyring.js'],
    use: "editPermission(keyring, ctx, target) → { permission, reason } / hasKey(keyring, actorRef)",
    all: [/keys?(?:ring)?\.(?:has|includes)\s*\(/, /owner/i],
    why: '判定だけ複製すると理由が失われ、無効化された操作が「押せないが why が言えない」状態になる。ADR-065 の disabled-as-quest はそこで壊れる',
  },
  {
    // ADR-113。「この click はこのドロップダウンのものか」は 2 実装あった:
    // HeaderMenus は引金だけを見て (surface を知らず)、ModeDropdown は器を見る。
    // 片方だけが fixed パネルを勘定に入れていたので、モバイルの ⋯ は一段目の行を
    // 押すと閉じるだけになっていた (原則 #11 の「入力は消費されたのに何も起きない」)。
    // 表示層の規則なので `.jsx` も走査する。
    name: 'ドロップダウンへの click の帰属 (要素の contains)',
    owners: ['src/view/DropdownContainment.js'],
    use: "isInsideDropdown(e.target, { trigger, surface })  — import from 'src/view/DropdownContainment.js'",
    scope: 'all',
    all: [/\.contains\??\.?\s*\(/, /target\b/],
    why: '帰属の判定が呼び出し側ごとに書かれると、fixed で描かれるパネルを勘定に入れ忘れた実装が必ず 1 つ生まれ、そこだけがパネル内の click を「外側」と読む (ADR-113 §力学 1)',
  },
  {
    // ADR-164 D2。把持の宣言が「どの tcp との関係か」を名指す欄は、読むのは
    // `resolveGraspFeature` だけ・書くのは `setEntityGraspTcp` だけ。関係の行
    // (`graspRelationsOf`) も解決済みの `.tcp` を読む。生の欄を呼び出し側で読み直すと、
    // 不正な値 (空文字・非文字列) を片方は MALFORMED、片方は「未宣言」と読み、
    // 行と Run の gate が別のことを言う。
    name: '把持の関係の右辺 (graspFeature.tcp の解釈)',
    owners: ['src/domain/graspFeature.js', 'src/context/DocBuilder.js'],
    use: "resolveGraspFeature(entity).tcp / graspRelationsOf({docDsl, sceneDsl}) — 書くのは setEntityGraspTcp",
    // 文字列の中の欄名 ('graspFeature.tcp' — 表のキー) は解釈ではないので当てない。
    all: [/\b(raw|feature|graspFeature)\??\.tcp\b(?!['"`])/],
    why: '同じ欄の解釈が 2 箇所にあると、壊れた値を一方は不正・他方は未宣言と読み、関係の行と Run の gate が食い違う (ADR-164 D2)',
  },
  {
    // ADR-164 D3。カメラは `camera` 宣言を持つフレームである。「このフレームはカメラか」を
    // 呼び出し側で `.camera != null` と書き直すと、宣言の形を変えた日 (配列・空オブジェクト
    // の扱い) に 1 経路だけ古い判定を続け、名簿・可視性の種・Run の gate が別の台数を数える。
    name: 'カメラの同一性 (camera 宣言の有無)',
    owners: ['src/domain/visionCamera.js'],
    use: "isCameraFrame(obj) / resolveCameras(objects) / cameraDeclarationOf(frame)  — import from 'src/domain/visionCamera.js'",
    all: [/\.camera\s*(?:[!=]==?\s*(?:null|undefined)|&&)|typeof\s+[\w.]+\.camera\b|!!\s*[\w.]+\.camera\b/],
    why: 'カメラか否かの判定が散ると、名簿・可視性の既定・Run の gate がそれぞれ違う台数を数える (ADR-164 D3 — 基数 0..N)',
  },
  {
    // ADR-164 D4。引き上げは把持の関係の欄 (`graspFeature.lift`) で、旧位置 (Solid の
    // `lift`) は読み替えて読む。どちらから読むか・両方あるとき何と言うかを決めるのは
    // `resolveDeclaredLift` だけ、書くのは `setEntityGraspLift` だけ (旧キーの削除も)。
    // 関係の存在 (`declaresGraspRelation`) は旧位置の有無を数える側。生の欄を呼び出し側で
    // 読み直すと、片方の住所だけを見て「未宣言」と言う第二の解釈が生まれる。
    name: '把持の関係の引き上げ (graspFeature.lift / 旧 lift の解釈)',
    owners: ['src/domain/targetLift.js', 'src/context/DocBuilder.js', 'src/domain/graspRelation.js'],
    use: "resolveDeclaredLift(entity) — 書くのは setEntityGraspLift、関係の有無は declaresGraspRelation(entity)",
    all: [/\b(e|entity|raw|feature|graspFeature|stored)\??\.lift\b(?!['"`])/],
    why: '2 つの住所の片方だけを読む解釈が増えると、旧文書の引き上げが別の経路では未宣言に見える (ADR-164 D4)',
  },
  {
    // ADR-165 D1。「この actor はエンドユーザか」は 2 つの住所から読む — 新しい欄
    // (`endUser: true`) と、0.1〜0.5 の文書が職能の欄に書いた旧値 (`role: "endUser"`)。
    // 呼び出し側で `role === 'endUser'` や `.endUser` を直接読むと、片方の住所だけを
    // 見た判定が生まれ、旧文書のエンドユーザが聞き取りの母集団から黙って落ちる。
    // 表示層 (actor の入力欄) も読むので `.jsx` を走査する。
    name: 'エンドユーザの立場 (endUser 欄 / 旧 role 値の解釈)',
    owners: ['src/context/ActorStance.js', 'src/context/ContextDslSchema.js'],
    use: "isEndUser(actor) / jobFunctionOf(actor) / endUsersOf(ctx)  — import from 'src/context/ActorStance.js'",
    scope: 'all',
    all: [/\.endUser\b|['"`]endUser['"`]|LEGACY_END_USER_ROLE/],
    why: '2 つの住所の片方だけを読む判定が増えると、旧文書のエンドユーザが別の経路では居ないことになり、聞き取りの空欄が数えられない (ADR-165 D1 / 原則 #31)',
  },
  {
    // ADR-165 D5。「この主張は判定基準の線か / 合意で凍っているか」は
    // CriteriaLine 1 箇所で決める。所有者の鍵より先に効く規則なので、
    // 呼び出し側で kpi.name と endUser を並べ直すと鍵が勝つ経路が 1 本生まれる。
    name: '判定基準の線の同一性 (線の欄か・合意で凍っているか)',
    owners: ['src/context/CriteriaLine.js'],
    use: "lineFieldOf(ctx, target) / isFrozenLineTarget(ctx, target) / isLineProposal(ctx, proposal)  — import from 'src/context/CriteriaLine.js'",
    scope: 'all',
    all: [/criteriaAgreement|\.agreed\b/, /\.line\b/],
    why: '凍結の判定が散ると、合意済みの線を所有者の鍵で直接書き換えられる経路が呼び出し側の数だけ生まれる (ADR-165 D5)',
  },
  {
    // ADR-165 D6 (PR4)。「この応答はいまの線についてのものか」は CriteriaTrialWire
    // 1 箇所で決める。非同期の応答を受けた側で currentLine と比べ直す形が散ると、
    // 古い線への答えを「見た案」として記録する経路がその数だけ生まれる。
    name: '判定基準の応答の同一性 (応答はいまの線についてのものか)',
    owners: ['src/context/CriteriaTrialWire.js'],
    use: "isAnswerForLine(requestedLine, ctx)  — import from 'src/context/CriteriaTrialWire.js'",
    // 合意の陳腐化 (CriteriaLine の pending と currentLine の比較) は別の問いなので、
    // 「問うた線 / 答え」を名指す行だけに当てる。
    all: [/sameClaimValue\s*\(|JSON\.stringify/, /currentLine\s*\(/, /\b(?:requested|asked|answer)/i],
    why: '古い線への答えが記録されると、「安全を削る前に何を見たか」が別の線の案を指す (ADR-165 D4 / D6)',
  },
  {
    // ADR-104 U2。「この提案は古びているか」は *保存しない* と決めた導出値なので、
    // 導出規則そのものが唯一の住所になる。散ると「4 つ目の状態」が事実上復活する。
    name: '提案の陳腐化判定 (from === 現在値)',
    owners: ['src/context/Proposal.js'],
    use: "isStale(ctx, proposal) / approvalGuards(ctx, proposal, keyring)  — import from 'src/context/Proposal.js'",
    // `from` を **現在値と** 比べる形だけを狙う。`from` と `to` を比べる形
    // (差分の有無 — R11) は別の問いなので当てない。
    all: [/\.from\b/, /readClaim\s*\(/],
    why: '陳腐化を各所で導出し直すと、比較の仕方が場所ごとにずれ、「まだ有効な提案」と「古い提案」の境界が呼び出し側の数だけ生まれる (ADR-104 U2)',
  },
]

test('同一性の導出規則は所有モジュール 1 箇所にのみ存在する (§1.1)', () => {
  const jsFiles  = collectSources({ jsx: false })
  const allFiles = collectSources({ jsx: true })
  assert.ok(jsFiles.length > 50, `src/ の走査に失敗している (${jsFiles.length} files)`)
  assert.ok(allFiles.length > jsFiles.length, '.jsx の走査に失敗している (scope:"all" の規則が空振りする)')

  /** @type {string[]} */
  const violations = []

  for (const rule of IDENTITY_RULES) {
    const owners = new Set(rule.owners)
    for (const abs of (rule.scope === 'all' ? allFiles : jsFiles)) {
      const rel = relPath(abs)
      if (owners.has(rel)) continue
      const lines = stripComments(readFileSync(abs, 'utf8'))
      lines.forEach((line, i) => {
        if (rule.all.every(re => re.test(line))) {
          violations.push(
            `${rel}:${i + 1}\n` +
            `      規則「${rule.name}」がここで再導出されている。\n` +
            `      → ${rule.use} を呼ぶこと (所有: ${rule.owners.join(', ')})\n` +
            `      なぜ: ${rule.why}\n` +
            `      該当行: ${line.trim()}`
          )
        }
      })
    }
  }

  assert.deepEqual(
    violations, [],
    `同一性の導出規則が所有モジュールの外で再実装されている:\n\n` +
    violations.map(v => `  • ${v}`).join('\n\n') + '\n'
  )
})

test('所有モジュール自身は規則を実装している (ガードが空振りしていない)', () => {
  // 所有側から規則が消えた (= リネーム等でガードが検査対象を失った) ことを検出する。
  // これが無いと、規則の実装が消えたときテストは「違反ゼロ」で緑になり続ける。
  for (const rule of IDENTITY_RULES) {
    const found = rule.owners.some(owner => {
      const lines = stripComments(readFileSync(repoPath(owner), 'utf8'))
      return lines.some(line => rule.all.every(re => re.test(line)))
    })
    assert.ok(found, `規則「${rule.name}」が所有モジュール (${rule.owners.join(', ')}) に見つからない — ` +
      'ガードが検査対象を失っている。IDENTITY_RULES の match か owners を更新すること。')
  }
})
