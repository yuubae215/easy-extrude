# 179. ロボットは自分がどの腕かを言う — 機種を 2 台目 (UR20) からロボットの実体の性質にする

- Status: Proposed
- Date: 2026-12-06
- Deciders: yuubae215 (ADR-178 の判断待ちへの返事 2026-12-06: 「URだけで良いから足しましょう」→ 可搬の大きい UR を足す。次の一手に「B からにしましょう」— この ADR を ADR-178 S1 より先に起票), Claude (起票)
- 状態台帳: S2 で `docs/STATE_LEDGER.md` に「ロボットの機種」の行を足す (機種の基数がアプリ全体で 1 → N、ロボット 1 台につき機種ちょうど 1 — D1。コードと同じ commit)
- 段: S1 (機種の行と DH・準拠フィクスチャ) → S2 (機種をロボットの性質に) → S3 (追加メニューと表示)
- Retires: GREP:src/controller/AppController.js::SHIPPED_ROBOT_MODEL_ID · GREP:src/view/robotSkeleton.js::ROBOT_MODEL_LABEL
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
  tradeoff: 機種を読む所を全部たどり直す手間 (S2)。旧い文書の読み方を決める必要がある (D2)。
- **B: 全体の設定 (アプリに 1 つの「今の機種」) を切り替えられるようにする。**
  tradeoff: 安いが、違う機種が同じシーンに並べない。パレタイズ (UR20) と小物 (UR5e) が同じ
  ラインにある配置 (Issue のライン連携型) を描けない。
- **C: UR5e を UR20 に置き換える。** tradeoff: 小物・5 kg の判定が全部 20 kg 機になる。
- **D: 何もしない。** tradeoff: ADR-178 の実測が画面で一度も使われない。

## Decision — Strategy

### D1. 機種はロボットの base フレームの宣言で、ロボット 1 台につきちょうど 1 つ

`robotRole: base` のフレームが `robotModel` (機種カタログの id) を持つ。値は閉じた語彙
(`ROBOT_MODELS` の鍵) で、知らない id は読み込みで理由つきで拒む (`robotModelById` が throw する
今の規律のまま)。layout と scene の両方のスキーマに任意の欄として足す (加算的)。

### D2. 欄の無い旧い文書は「UR5e と読む」ことを、宣言された 1 つの規則として持つ

欄が無い base フレームは、明示の既定表 (`EXPLICIT_DEFAULTS` と同じ形 — 未宣言の種で throw する表)
に 1 行置いた「旧い文書の読み方: UR5e」で読む。黙った `??` では埋めない。画面には「機種: UR5e
(旧い文書 — 未記入)」と、宣言された UR5e と区別して出す。保存し直すと欄が書かれる。
**この読み方は当事者の判断待ち** (木の `owner-decision`) — 代案は「欄が無ければ機種未宣言として
扱い、運動学と包絡を出さない」(より厳密だが、旧い文書の判定がすべて止まる)。

### D3. 機種の行は DH・包絡・出所を持ち、包絡は DH 帯に縛る (ADR-141 を行ごとに)

UR20 の行を足す。DH は UR の公表値で S1 で出所と照合する (起票時の値:
d1=0.2363 / a2=−0.8620 / a3=−0.7287 / d4=0.2010 / d5=0.1593 / d6=0.1543 m)。
包絡の最大は公表の作業半径 1750 mm で、ADR-141 の帯に入ることを行ごとに検査する:

```
lower = |a2| + |a3|            = 1.5907 m
upper = lower + |d5| + |d6|    = 1.9043 m        1.5907 ≤ 1.750 ≤ 1.9043   ✓
```

`reachMin`・`wristConeHalfAngle` は S1 で出所つきで決める (UR5e の値を流用しない)。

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

### D6. UR20 の描画は骨格の形で出し、写実の形は残し

骨格の形は機種の DH から描く鎖 (UR20 用の骨格 URDF) で出す。写実の形 (UR のメッシュ、
`public/robot/ur5e_visual` 相当) は UR20 の分を同梱しない。写実を選んでいても UR20 は骨格で描き、
「この機種の写実の形はまだ無い」と言う (原則 #11 — 黙って UR5e のメッシュを被せない)。
メッシュの同梱は残し (`docs/DEFERRAL_LEDGER.md` DEF-085)。

### D7. 追加メニューは機種を選ばせ、隠れた既定を持たない

`Shift+A → Robot` は機種の一覧 (UR5e / UR20) を出す。どちらを足したかはロボットの宣言として
書かれる。

## Consequences — Evidence と tradeoff

- 肯定的: ADR-178 の実測が UR20 の配置で使える。違う機種が同じシーンに並ぶ。機種を読む所が
  1 本の道 (base フレーム → 行) になり、読み落としが検査で見える。
- 受け入れるコスト: 機種を読む所を全部たどり直す (S2)。UR20 の写実の形が当面無い (D6)。
- 当事者の判断待ち: D2 の旧い文書の読み方 (UR5e と読む / 未宣言として止める)。
- 検証(証拠): goal ごとの支えの正本は `docs/gsn/adr-179-a-robot-says-which-arm-it-is.gsn`。
  見込み — S1: `robotModel.test.js` に UR20 の帯の検査、準拠フィクスチャ。S2: 機種の違う 2 台の
  シーンの単体テスト、スキーマの往復。S3: 追加メニューで UR20 を足して骨格が UR20 の長さで描かれる確認。
- 波及 (blast radius): `src/domain/robotModel.js` / `schema/layout-1.1.schema.json`・`schema/scene-1.4.schema.json`
  (任意の欄) / 機種を読む所 (`AppController`・`robotSkeleton`・`RobotStage`・`robotKinematics`) /
  追加メニュー / `fixtures/cross-language/`。契約・`core/` の解法は不変。

## Lens notes

- 基数 (原則 #31): 機種の基数がアプリ全体で 1 → N。ロボット 1 台あたりは 1 で、0 (D2 の代案) を
  許すかが判断待ち。台帳の基数列に両方を書く。
- 真実の源は一つ (§1.1): 描く鎖・運動学・包絡を機種の行から導き、ロボットに長さを直接持たせない。
