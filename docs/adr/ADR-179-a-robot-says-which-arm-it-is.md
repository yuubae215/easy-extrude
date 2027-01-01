# 179. ロボットは自分がどの腕かを言う — 機種を 2 台目 (UR20) からロボットの実体の性質にする

- Status: Accepted (2026-12-07 — 当事者が S2 の俯瞰で Q1〜Q3 に「推奨で良い」。**段階実装: S1〜S4 すべて実装済み** — 下の「実装メモ (S2)」「実装メモ (S3)」「実装メモ (S4)」) — 起票時: Proposed (2026-12-06)
- Date: 2026-12-06
- Deciders: yuubae215 (S4 の俯瞰の Q4〜Q6 に「推奨で良いです」2026-12-10。S3 の俯瞰の Q1〜Q4 に「良いよ」2026-12-09。S2 の俯瞰の Q1〜Q3 に「推奨で良い」2026-12-07。S1 の俯瞰の Q1〜Q3 に「推奨で良い」2026-12-06。ADR-178 の判断待ちへの返事 2026-12-06: 「URだけで良いから足しましょう」→ 可搬の大きい UR を足す。次の一手に「B からにしましょう」— この ADR を ADR-178 S1 より先に起票。D2 の判断待ちへの返事 2026-12-06: 「案1が優しくはあるけど、まだ運用開始してないから案2でも良いよ。安い方で」), Claude (起票)
- 状態台帳: S2 で `docs/STATE_LEDGER.md` に「ロボットの機種」の行を足す (機種の基数がアプリ全体で 1 → N、ロボット 1 台につき機種ちょうど 1 — D1。コードと同じ commit)
- 段: S1 (機種の行と DH・準拠フィクスチャ) → S2 (機種をロボットの性質に) → S3 (追加メニューと表示) → S4 (UR20 の写実の形をプリミティブで組む — D6)
- Retires: GREP:src/controller/AppController.js::SHIPPED_ROBOT_MODEL_ID · GREP:src/view/robotSkeleton.js::ROBOT_MODEL_LABEL · GREP:src/view/RobotStage.js::NoRealisticShapeError · GREP:src/controller/AppController.js::NoRealisticShapeError · GREP:src/domain/robotModel.js::realisticShape
- Supersedes / Superseded by: なし。ADR-141 が予告した分岐 (「2 台目を足した日に、機種は定数ではなくロボットの実体の性質になる」— `src/domain/robotModel.js` の `SHIPPED_ROBOT_MODEL_ID` の注釈) を実行する。ADR-141 の決定 (宣言した包絡を描く鎖の DH 帯に縛る) はそのまま行ごとに適用する

## Context — Goal と力学

### 出所

ADR-178 の実測の行 (パレタイズ／デパレタイズ、旋回角 90°・180°) は可搬 20 kg 級の協働ロボットで
測ったもので、アプリが持つ唯一の機種 UR5e (可搬 5 kg) の行として持つと、5 kg 機の見積として
出してしまう。当事者は UR 系だけでよいから大きい機種を足すと決めた。可搬 20 kg 級の UR は UR20。

### Goal (性質)

> **画面のロボットは 1 台ずつ、自分がどの腕かを言う。描く鎖・運動学・リーチの包絡・機種に結ぶ
> 表 (ADR-178 の実測など) は、すべてそのロボットの機種から導かれ、別の機種の値が混ざらない。**

### 力学

1. **機種は今は定数である。** ADR-141 は、機種の基数が 1 なので選択子を作らなかった (核 §5)。
   その代わり「どの腕か」を読む所はみな `SHIPPED_ROBOT_MODEL_ID` と 1 本の URDF を直接読む。
   2 台目が来ると、読む所ごとに「どのロボットの機種か」を問う必要が出る — 読み落とした所は黙って
   UR5e の値を使う (ADR-141 が直した欠陥と同じ形 — 源が 2 つ)。
2. **基数 1 と N は別世界である (原則 #31)。** 機種が 2 つになると、同じシーンに違う機種が並ぶ。
   1 台のフィクスチャでは、機種をロボットごとに引いているか、全体の定数を引いているかを区別できない。
3. **契約はもう足りている。** request の `robot.kinematics` は kind 判別の閉じた union で、
   `universalRobots` は DH の 6 つの長さを運ぶ — UR20 は同じ kind で長さが違うだけ。`core/` の
   閉形式 IK (`ur_kinematics.py`) も長さを入力に取る。契約の版上げは要らない。
4. **旧い文書には機種の欄が無い。** 今までの layout・scene はすべて UR5e を描いていたが、それを
   書いた欄は無い。読み込みで既定を埋めると「宣言された UR5e」と「誰も書かなかった」が区別できない
   (原則 #31)。

### 位置

```mermaid
flowchart LR
  M["機種カタログ<br/>ROBOT_MODELS (行: DH・包絡・出所)"]
  R["ロボットの base フレーム<br/>robotModel: id"] --> P["そのロボットの機種の行"]
  M --> P
  P --> K["運動学 (DH) → 契約の robot.kinematics"]
  P --> S["描く鎖 (骨格)"]
  P --> E["リーチの包絡"]
  P --> T["機種に結ぶ表<br/>(ADR-178 の実測の行)"]
```

## Options considered

- **A (採用): 機種をロボットの base フレームの宣言にし、読む所はすべてその行から導く。**
  tradeoff: 機種を読む所を全部たどり直す手間 (S2)。欄の無い文書は機種を選ぶまで判定が止まる (D2)。
- **B: 全体の設定 (アプリに 1 つの「今の機種」) を切り替えられるようにする。**
  tradeoff: 安いが、違う機種が同じシーンに並べない。パレタイズ (UR20) と小物 (UR5e) が同じ
  ラインにある配置 (Issue のライン連携型) を描けない。
- **C: UR5e を UR20 に置き換える。** tradeoff: 小物・5 kg の判定が全部 20 kg 機になる。
- **D: 何もしない。** tradeoff: ADR-178 の実測が画面で一度も使われない。

## Decision — Strategy

### D1. 機種はロボットの base フレームの宣言で、ロボット 1 台につきちょうど 1 つ

`robotRole: base` のフレームが `robotModel` (機種カタログの id) を持つ。値は閉じた語彙
(`ROBOT_MODELS` の鍵) で、知らない id は読み込みで理由つきで拒む (`robotModelById` が throw する
今の規律のまま)。layout・scene・context の 3 つのスキーマに任意の欄として足す (加算的)。

当事者回答-3形式 (2026-12-07、S2 の俯瞰 Q1): 手 (`hand`) と同じく 3 形式すべてに足す。context が欄を
持たないと、書き足す同梱の 5 本のうち context 形式の 2 本が保存し直すたびに機種を黙って失う。
3 つの enum がカタログの鍵と一致することは `src/RobotModelAgreement.test.js` が問う。

### D2. 欄の無い文書の機種は未宣言で、推し量らない

欄が無い base フレームのロボットは「機種が宣言されていない」状態で読む。運動学・包絡・機種に結ぶ表は
出さず、その理由 (「機種が宣言されていない — ロボットの機種を選ぶ」) を出す (原則 #11・#31)。
旧い文書を UR5e と読む規則は持たない。同梱の文書で base フレームを持つのは `examples/` の 5 本だけ
なので、S2 でその 5 本に `robotModel: "ur5e"` を書き足す (同じ commit)。

当事者回答-旧い文書 (2026-12-06): まだ運用を始めていないので、旧い文書を読む規則 (案 1) は作らず、
安い方 (未宣言として止める) にする。

当事者回答-未宣言の絵 (2026-12-07、S2 の俯瞰 Q2): 未宣言のロボットには腕を描かない (stage を作らない)。
土台の座標系は残り、手先は腕なしの位置 (`NO_ARM_FLANGE_POSE` — 土台と一致) に置き、ロボットの
パネルが理由を言い、そこで機種を選ぶ。機種の無い仮の腕は描かない — 宣言されていない形を見せない。

### D3. 機種の行は DH・包絡・出所を持ち、包絡は DH 帯に縛る (ADR-141 を行ごとに)

UR20 の行を足す。DH は `public/robot/skeleton_ur20.urdf` の関節原点が持ち、その値は Universal Robots
自身の ROS 2 description (`Universal_Robots_ROS2_Description`、`config/ur20/default_kinematics.yaml`、
BSD-3) と一致する (S1 で照合 — d1=0.2363 / a2=−0.862 / a3=−0.7287 / d4=0.201 / d5=0.1593 / d6=0.1543 m)。
関節の限界も同じパッケージの `joint_limits.yaml` から取った。包絡の最大は公表の作業半径 1750 mm で、
ADR-141 の帯に入ることを行ごとに検査する:

```
lower = |a2| + |a3|            = 1.5907 m
upper = lower + |d5| + |d6|    = 1.9043 m        1.5907 ≤ 1.750 ≤ 1.9043   ✓
```

1750 mm は S1 の時点で UR のサイトを読めず再照合できていない (行の出所に書いた)。

`reachMin`・`wristConeHalfAngle` は腕の公表値ではない — 運動学を宣言しないときの円錐近似の
パラメータで (ADR-127)、UR5e の行の値 (0.2 m / 1.05 rad) にも出所が無かった。S1 で両方の行に
「近似のための宣言値で公表値ではない」と出所 (`proxyProvenance`) を書き、UR20 も同じ値を持つ
(当事者 2026-12-06 — S1 の俯瞰 Q2 を推奨どおり)。

### D4. どの腕かを読む所は、ロボットごとにその機種の行から導く

運動学 (`robot.kinematics` の DH)・描く鎖・FK の近似プレビュー (ADR-144)・リーチの包絡・
把持パネルに渡す `robotModel` は、すべて「対象のロボットの base フレーム → 機種の行」で引く。
`SHIPPED_ROBOT_MODEL_ID` を読むのは機種カタログの中だけになり、`AppController` と
`robotSkeleton` の全体定数は消える (`Retires:`)。検査は、機種の違う 2 台を並べたシーンで、
それぞれの運動学と包絡がそれぞれの行になることを焼く (原則 #31 — 1 台では区別できない)。

### D5. 契約と core/ は変えない — 準拠フィクスチャに UR20 を足す

request の `universalRobots` に UR20 の DH が載るだけで、版上げは無い。`src/robotics/urKinematics.js`
は `core/` の導出なので、`fixtures/cross-language/` に UR20 の逆運動学のケースを **core/ が数を生む形で**
足し、`CrossLanguageDerivation.test.js` が両側で問う (同じ PR)。

### D6. UR20 の写実の形は UR のメッシュを使わず、プリミティブ図形で組む

骨格の形は機種の DH から描く鎖 (UR20 用の骨格 URDF) で出す。写実の形には UR のメッシュを使わない:
UR20 のメッシュは UR の「Terms and Conditions for use of Graphical Documentation」に従い、OSI の
定義に沿わず「一定の制限」付きで (UR の ROS 2 description の README)、その本文はこのリポジトリの
環境から読めなかった。公開リポジトリから GitHub Pages で配信するのは再配布にあたりうるので、
条件を確かめられないまま同梱しない。

当事者回答-UR20メッシュ (2026-12-06): 「利用条件引っかかりそうだったら、プリミティブ図形のメッシュで
構成したやつでいいよ」。UR20 の写実の形は、円柱・球などのプリミティブで UR らしい外形 (関節の
キャップ・太い肩と肘・細い手首) を組んだものにする (S4)。関節原点は骨格 URDF と同じ DH なので、
描いた腕と判定する腕は同じ 1 台のまま。S4 が入るまでは、写実を選んでいても UR20 は骨格で描き、
「この機種の写実の形はまだ無い」と言う (原則 #11 — 黙って UR5e のメッシュを被せない)。

### D7. 追加メニューは機種を選ばせ、隠れた既定を持たない

`Shift+A → Robot` は機種の一覧 (UR5e / UR20) を出す。どちらを足したかはロボットの宣言として
書かれる。

当事者回答-S3までの追加 (2026-12-07、S2 の俯瞰 Q3): S2 から S3 までのあいだ、`Shift+A → Robot` は
`robotModel: "ur5e"` を**文書に書く** (`SceneService.addRobot(ROBOT_MODEL_ID.UR5E)`)。読み込み時に
既定を埋めるのとは違い、書かれた宣言として残る。S3 で機種の一覧に置き換える。既に在るロボットの
機種を選び直す場所として、S2 でロボットのパネル (`ArmDeclarations`) に機種の選択を置く。

## Consequences — Evidence と tradeoff

- 肯定的: ADR-178 の実測が UR20 の配置で使える。違う機種が同じシーンに並ぶ。機種を読む所が
  1 本の道 (base フレーム → 行) になり、読み落としが検査で見える。
- 受け入れるコスト: 機種を読む所を全部たどり直す (S2)。UR20 の写実の形は UR の外形そのものではなく、プリミティブで組んだ近似になる (D6)。
- 当事者の判断 (2026-12-06 に決着): 欄の無い文書は機種未宣言として止める (D2)。手元に保存した
  旧い文書は、開いて機種を選び直す必要がある — 運用開始前なので受け入れる。
- 検証(証拠): goal ごとの支えの正本は `docs/gsn/adr-179-a-robot-says-which-arm-it-is.gsn`。
  見込み — S1: `robotModel.test.js` に UR20 の帯の検査、準拠フィクスチャ。S2: 機種の違う 2 台の
  シーンの単体テスト、スキーマの往復。S3: 追加メニューで UR20 を足して骨格が UR20 の長さで描かれる確認。
- 波及 (blast radius): `src/domain/robotModel.js` / `schema/layout-1.1.schema.json`・`schema/scene-1.4.schema.json`
  (任意の欄) / 機種を読む所 (`AppController`・`robotSkeleton`・`RobotStage`・`robotKinematics`) /
  追加メニュー / `fixtures/cross-language/` / `examples/` の 5 本 (欄の書き足し)。契約・`core/` の解法は不変。

## Lens notes

- 基数 (原則 #31): 機種の基数がアプリ全体で 1 → N。ロボット 1 台あたりは 0 (未宣言 — D2) か 1。
  台帳の基数列に両方を書く。
- 真実の源は一つ (§1.1): 描く鎖・運動学・包絡を機種の行から導き、ロボットに長さを直接持たせない。

## 実装メモ (S2) — 2026-12-07

- 読み手の道は 1 本: `robotModelOf(baseFrame)` (`src/domain/robotModel.js`) → カタログの行 →
  `ROBOT_ARMS` (`src/view/robotSkeleton.js` — 機種ごとに URDF から描く鎖・運動学・関節の順・フランジの
  休止姿勢・包絡を導く)。`SceneService` は機種ごとのフランジの表を受け、tcp をそのロボットの機種の
  フランジで合成する。`RobotStageSet.sync` はロボットごとに腕を受け、未宣言なら stage を作らず、機種が
  変わったら作り直す。`GraspController` は探索の主語の機種の運動学を載せ、未宣言なら理由つきで止める。
- 書き手: `SceneService.addRobot(modelId)` / `setRobotModel()`、文書が知る base は
  `DocBuilder.setEntityRobotModel` (ADR-129 の分割)。取り消しは `SetRobotModelCommand`。
- 全体の定数 `SHIPPED_ROBOT_MODEL_ID`・`ROBOT_MODEL_LABEL` は消えた (`Retires:` — Accepted になったので
  `pnpm test:adr` が以後ずっと不在を問う)。`reachEnvelopeFor` は機種を必須の引数に取る。
- UR20 で写実を選ぶと、`NoRealisticShapeError` で骨格のまま理由を言う (D6 — S4 まで)。
- 同梱の `examples/` 5 本に `robotModel: "ur5e"`。ロボットの実体を持たず事実だけで腕を語る
  `cell_region_context.json` の reach は、カタログのどれかの腕であることを問う (比べる機種が無いため)。
- 読み違えやすい点: e2e の旧い形式の文書 (`tcp-mount.spec.js` の ADR-151 以前の layout) にも機種を足した。
  そのテストが問うのは tcp の取付けの軸で、機種が無いと腕が描かれず別の軸で落ちるため。未宣言の場合は
  `e2e/robot-model.spec.js` が別に問う。

## 実装メモ (S3) — 2026-12-09

当事者は S3 の俯瞰の Q1〜Q4 を推奨どおりとした (2026-12-09)。

- **並べ方 (Q1):** 追加メニューに見出し「Robot」を設け、その下に機種カタログ `ROBOT_MODELS` の行を
  そのまま並べる (Place・Assets 群と同じ形 — メニューは機種の写しを持たない)。機種を言わない「Robot」の
  行は無い。ホバーに頼らない平らな行なので、スマホのツールバーの Add も同じメニューで足りる。
- **機種を渡さない追加 (Q2):** `AppController._addRobot(modelId)` と e2e 用の `__easyExtrude.addRobot(modelId)`
  は機種を必須にし、無ければ何も作らず throw する。`_addObject('robot')` の分岐は消え、機種の無い道は
  残っていない。S2 の暫定 (`addRobot(ROBOT_MODEL_ID.UR5E)` を書く — D7 の当事者回答) はここで退いた。
- **表示 (Q3):** 追加の通知に機種名を入れる (`Robot "robot_base_2" (UR20 (6-axis)) added`)。
  オブジェクト一覧には出さない — 機種の確認と選び直しは S2 のロボットのパネルが持つ。
- **検証 (Q4):** e2e が描いた腕の関節原点の間を測る (`RobotStage.jointWorldPositions` — 読むだけの口)。
  上腕 = 肩→肘 = |a2|、前腕 = 肘→手首 1 = hypot(a3, d4) (d4 は関節軸方向のずれなので、a3 単独の
  729 mm ではなく 755.9 mm が描いた距離になる)。期待値はメーカーの DH から書き、同梱 URDF からは読まない
  (違う機種の URDF で描いたら、その URDF が書かなかった数と食い違うように)。同じテストで UR5e も測り、
  機種の違う 2 台で焼く (原則 #31)。手先の一致だけでは、届く距離が同じで比率の違う腕を区別できない。
- 論証木の満期 (S3・D7 の `GREP:AddMenu.jsx::UR20`) は、一覧を表から作ったので永久に発火しない形だった。
  証拠ノードに置き換えたので満期は無くなった。

## 実装メモ (S4) — 2026-12-10

当事者は S4 の俯瞰の Q4〜Q6 を推奨どおりとした (2026-12-10)。

- **作り方 (Q4):** (2027-01-01: ADR-261 D5 で、この形は `skeleton_ur20.urdf` に移り、ファイルは 1 つになった) `public/robot/ur20_primitive_visual.urdf` — 関節 (名前・型・原点・軸・限界) は `skeleton_ur20.urdf` の写しで、
  違うのは `<visual>` だけ。関節の筐体と管、端の蓋と帯、金属のツールフランジを円柱だけで組む (色は 2027-01-01 に替えた。ADR-261 D2)。
  半径は UR20 の大きさに目で合わせた近似だった (2027-01-01 に、仕様書の図面から読んだ直径に直した。ADR-261 D3)。フランジ面は wrist_3_link の原点 (tool0) に置いた。
  円柱だけなので fetch せず `robotSkeleton.js` が `?raw` で同梱する。UR5e のメッシュと違い base の yaw の補正は要らない。
- **語彙 (Q5):** (2027-01-01: ADR-261 で、どの機種もプリミティブになり、この語彙は消えた) カタログの `realisticShape: boolean` を、閉じた語彙 `realisticLook` (`vendorMeshes` / `primitives`) と
  `realisticUrdf` (primitives のときだけ) に置き換えた。読み込みは `realisticRobotAsset.instantiateRealisticRobot(arm)` の 1 か所で、
  語彙ごとの表 `INSTANTIATE_BY_LOOK` が知らない語で throw する。写実の形を持たない機種が 0 になったので、
  `NoRealisticShapeError` とその通知・パネルの文言の分岐は消し、`Retires:` に足した (Accepted なので `pnpm test:adr` が以後不在を問う)。
- **表示 (Q6):** 通知は出さない。UR20 のロボットのパネルの見た目の行が
  「appearance: realistic — UR20 (6-axis) built from primitive shapes (an approximation; the vendor meshes are not shipped)」と言う。
- **検証:** `RobotVisualStyleAgreement.test.js` は写実の作り方が `primitives` のすべての機種について、関節が骨格と一致し
  FK のフランジ姿勢が一致し、mesh 要素が 0 でフランジ面が tool0 にあることを問う (3 台目の機種も素通りしない)。
  e2e (`robot-model.spec.js`) は起動の既定 (写実) のまま UR20 と UR5e を足し、両方が写実で描かれ、描いた上腕・前腕が
  メーカーの DH と一致し、失敗の通知が出ないことを問う。
- **見た目の確認 (目視 1 枚):** UR の形として読める。ただし舞台の光が暖色なので、明るい灰が黄土色寄りに見え、
  暗い蓋は遠目では目立たない — 色は近似の範囲として受け入れた (判定には何も使わない)。

