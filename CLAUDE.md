# 🏛️ easy-extrude — Core Architecture & Meta Mental Model

Voxel-based 3D modeling app built with Three.js + Vite. Deployed to GitHub Pages.
For project structure, MVC design, and features see `README.md`.

## Constitutional Rules (read before any code change)

一般則は常時 load の `.claude/rules/` にある — 純粋/副作用の分離は**原則 #3**、
locking 戦略を実装前に決めるのは**原則 #7** (`docs/CONCURRENCY.md`)、依存を内向きに
保つのは**核 §1.1「依存方向 (Clean Architecture)」**。ここに書き写さない (§1.1)。

このリポジトリ固有の写像だけを置く (**番号で参照しない** — 番号は行が増減するたびに
外部の引用を静かに壊す。名前で引く):

- **DDD Entity Core** — 設計の中心は `src/domain/` のドメイン実体。
- **MVC coordination** — Controller は薄く、入力イベントを Model/Service 呼び出しと
  View 更新へ翻訳するだけ。ビジネスロジックは Domain、描画は View。

## スコープ境界 (レイヤ境界 — 2026-07-19 に repo 境界から改定)

grasp-search バックエンド (`core/`) の同居により、このリポジトリは
**フロント → 契約 → バックエンド** の 3 層 monorepo になった。かつて
「repo の外」で守っていた線は、いま **レイヤ間の線** として同じ強度で守る。

| レイヤ | 置き場所 | 責務 |
|--------|---------|------|
| フロント | `src/` (+ `schema/`, `examples/`) | ブラウザ 3D エディタ / Layout・Context DSL の公開スキーマ・コンパイラ・バリデータ / 決定的 core (`SynonymQuotient`・`CanonicalForm`) |
| 契約 | `packages/grasp-contract` (repo 内の中立正本 — ADR-082 で submodule から吸収) | BFF ⇄ コアAPI の I/O JSON Schema + `contractVersion` (ADR-074) |
| バックエンド | `server/` (BFF) + `core/` (Python 判定エンジン + FastAPI, uv 管理) | 制約の **解法**: 候補生成 → ドメイン段階フィルタ (リーチ/IK/把持性/可視性/干渉 — ADR-075/081) → 加重スコア (ADR-076)、propose-only レコメンドレーン (ADR-077)、bin-picking シーン層 (ADR-078)、判定基準の聞き取りレーン — 案・関心・差し出すもの (ADR-165 D6) |

`templates/` は手書き完成 DSL テンプレ (契約形式リクエスト実例) = バックエンドレイヤ
付属の受け入れフィクスチャ (`core/tests/test_templates.py` が消費)。フロントの
`examples/` (Layout/Context DSL のギャラリー種) とは別物。

不変の規律 (repo 同居後も変わらない):

- **`src/` は重い処理を持たない。** 置き場所の判定は §AI 向けガード ただ 1 箇所で
  行う (ADR-146 → ADR-175)。**ここに軸を複製しない** (§1.1) — かつてこの行に在った
  話題の列挙は ADR-146 が、「アイデアも持たない」は ADR-175 が退役させた。
  フロントは DSL で `ik_solvable` 等の **参照名を宣言**し、結果は契約経由で受け
  取って表示する。`src/` から `core/` を import する経路は存在しない
  (越境は必ず HTTP + 契約)。
- **decide / propose の動詞境界 (ADR-056/077)。** 等価/対応を **決定** するのは
  フロント側の決定的 core (キュレーション同義語商 + 正規形シグネチャ + 構造 diff +
  exact-color reconcile)。embedding / 類似度で **提案・ランキング** するのは
  `core/recommendation/` の propose-only レーンで、真偽値を返さない。辞書
  (`QUOTIENT_TABLE`) に行を足せばその語は決定的 core へ昇格する (正攻法の拡張点)。

## BFF と契約 (越境防止)

契約 (BFF ⇄ コアAPI の I/O) の正本は JSON Schema パッケージ
(`@easy-extrude/grasp-contract` = `packages/grasp-contract`、ADR-082 で submodule から
repo 内へ吸収) にある。BFF (TS) は Schema から型を *導出*、`core/` (Python) は pydantic を
Schema への *binding* として準拠テストで縛る — どちらも契約を *定義/拡張* しない。
**response** 契約 (デプロイ境界) の変更は Schema + `contract-version.json` を **同一 PR で**
更新する意図的な版上げ行為のみ (response schema 変更に版上げが無ければ CI `contract-wall`
が fail — ADR-082/084 §4。デプロイ単位間のズレは従来どおりコアAPI が 400 で即拒否 —
ADR-074)。**request** 側は open payload / layoutVersion 統治の非対称なので、optional 追加は
contractVersion を上げない (ADR-083/084 の先例 — 壁は request スキーマを見ない)。

統治 (ADR-060 / PHILOSOPHY #29): ワイヤに載せるのは *ソルバが決定した事実* のみ
(score 層は閉 `additionalProperties:false`、pose は **kind 判別の有界 union**)。
演出 (接近ベクトル・ゴースト色・アニメ) はクライアントで *導出* し、契約に足さない
(`optional` 兄弟を生やさない = 無限成長の防止)。新しい姿勢表現は kind を 1 つ足す =
版を上げる意図的行為。

## AI 向けガード

ある計算を `src/` に置いてよいかは **2 軸を順に問って**判定する (ADR-146、アイデア軸は ADR-175 で退役)。
話題の列挙 (「IK / 干渉 / リーチ / 安定性」) で判定しない — 列挙に無い計算が来た日に
何も答えず、列挙に在る計算でも理由が違えば答えが違うため (ADR-053 が FK による到達
判定を front に許しているのがその例)。

1. **重いか** (探索・組合せ・反復 — モンテカルロを含む) → **`core/` のみ**。計算資源を
   端末へ押し付けない。
2. **公知の閉形式・一般ロジック・アイデアか** (順運動学・DH 変換・幾何プリミティブ・単位変換・
   正規形、およびコスト関数・重み・ランキング・ヒューリスティック・判断知) → **`src/` 可**。
   アイデアは**使う側に置く** (画面で使うなら `src/`、判定エンジンが使うなら `core/` — ADR-175。
   リポジトリは public なので隠す理由は無い)。**両側に要るものは第二の源ではなく*導出*として** = 共有フィクスチャの
   準拠テストを**同じ PR で**置く (`fixtures/cross-language/` + 登録簿
   `src/robotics/CrossLanguageDerivation.test.js`)。§1.1 が禁じるのは*複製*ではなく
   **源が 2 つになること**で、源が 1 つであり続けることを機械が問うなら二つ目は導出
   である (BFF が schema から型を導出するのと同じ形)。

どの軸も真にならない計算は「**まだ決めていない**」— **「対象外」と書かない**
(原則 #29 の二状態。対象外と書けば次に問われたとき決着済みに見える)。

ワイヤに載るのは *ソルバが決定した事実* だけ (ADR-060 / 原則 #29) — フロントのアイデアで
出した答えはフロントの答えとして示し、エンジンの判定を名乗らない。判定は確率を使ってよい
(宣言した閾値と、モンテカルロなら試行数と乱数の種を宣言して決定的にする — ADR-175 D5)。

1 に当たるコードを `src/` に書こうとしたら**作業を中断**し、「それは `core/` の
責務です (重い計算は端末に押し付けない — 越境は契約経由)」と促して `core/` 側へ誘導する
こと。`core/` 内での解法実装は in-scope (ADR-075 の pure/副作用規律に従う)。

同様に、**embedding / コーパス / 外部知による曖昧マッピングの提案・ランキング** を
`src/` の決定的 core に混ぜようとしたら、**作業を中断**し「それは `core/recommendation/`
の propose-only レーンの責務です (決定は `SynonymQuotient`/`CanonicalForm`、提案は
lane — 動詞境界 ADR-056/077)」と促すこと。lane は真偽値 (等価か否か) を決して返さない。
キュレーション辞書 (`QUOTIENT_TABLE`) への行追加と決定的な `CanonicalForm` は
フロント側 in-scope。

**response** 契約 (`*-response.schema.json`) を **contractVersion bump なしで** 編集しよう
としたら中断 — response 契約変更は Schema + `contract-version.json` + 両側の導出/準拠テストを
同一 PR で更新する版上げ行為としてのみ行う (ADR-082/074/084 §4。閉層に `optional` 兄弟を
生やさない統治 ADR-060 は従来どおり)。**request** 契約への optional 追加は版上げ不要だが、
`robot` 等の閉じたオブジェクトに足す場合はスキーマ更新自体は必要 (open payload で
素通しできるのは `additionalProperties:true` の階層のみ)。

## Document navigation

コード変更前に関連ドキュメントを引く。キーワード → 「まず読む」の全索引は
**`docs/NAVIGATION.md`** (on-demand — 自動ロードしない)。主要な入口だけ挙げる:

| Topic | Read first |
|-------|-----------|
| 使っている計算・式・アルゴリズム | `docs/ALGORITHMS.md` (置き場所の表 + 運動学・干渉・gauge の式) |
| philosophy / 原則 #N | `docs/PHILOSOPHY.md` (正本; 常時 load のダイジェストは `.claude/rules/10-principles.md`) |
| architecture / design / why | `docs/ARCHITECTURE.md` → `docs/adr/README.md` (`/adr <topic>` で検索) |
| state machine / mode / FSM | `docs/STATE_LEDGER.md` (台帳=索引) → `docs/STATE_TRANSITIONS.md` (図の正本), ADR-008/039 |
| screen / UI / layout | `docs/SCREEN_DESIGN.md`, `docs/LAYOUT_DESIGN.md` |
| events / input | `docs/EVENTS.md` |
| concurrency / async | `docs/CONCURRENCY.md` |
| 実装ルール | `docs/CODE_CONTRACTS.md` (index → detail 必要分のみ) |
| 上記以外のキーワード | `docs/NAVIGATION.md` の trigger 表 |

**`/adr <topic>`** — slash command to search the ADR index.

**`/whiteboard [作業]`** — 実装前の一拍俯瞰 (核 §2)。**語彙の充足 (原則 #33 — 言いたい文が今の語で言えるか)** / Goal / 触る実体の状態表 (**基数 0·1·N
込み**) / 同一性の所有者 / blast radius / 検証の形 を、コードを書く前に出させる。
出力は**リポジトリを見返さずに読める**形で出す (要約 → 決めてほしいこと → 各節。見出しの直後に
「この節に並ぶもの」、内部語は初出で言い換える)。この形は報告を出す全コマンドに共通で、正本は `.claude/READABLE-OUTPUT.md`、問い所 = `src/ReadableOutput.test.js`。
「憲法に従って」より狭く名指しした要求のほうが通る (原則 #20) ので、その狭い要求を
コマンドとして常備したもの。

### ADR の段の実装 — 俯瞰を先に出し、合意を待つ

ADR の段 (`S1b` / `M5b` / `PR2` …) の実装を頼まれたら、**コードを 1 行も書く前に** `/whiteboard` の
§0〜§6 を出し、**当事者の合意を待ってから**実装に入る。依頼が「進めてください」の 1 行でも同じ。
ADR が何を作るかを決めていても、どう読むか (曖昧な決定の読み方・何から導出するか・既存の規律を
外すか) は段ごとに残り、それは当事者が決める。事後に出した俯瞰は作ったものの説明にしかならない —
2026-10-24、ADR-168 S1b は実装・push の後に俯瞰が出され、3 つの判断が一人で決まっていたため
当事者が実装をすべて取り消した (`.claude/kernel-log.md`)。
問い所 = `.claude/hooks/stage-whiteboard-nudge.sh` (UserPromptSubmit — 依頼が入った瞬間に助言する。
発火と非発火の両方を `src/StageWhiteboardNudge.test.js` が走らせて問う)。

Create a new ADR when a design choice is non-obvious or hard to reverse.
Update `docs/adr/README.md` index whenever an ADR is added or superseded.

Orient (核 §2) は `git log --oneline -15` + `docs/adr/README.md`。セッション履歴の
複製は持たない — 起きたことの正準は git log、設計判断は ADR
(`docs/SESSION_LOG.md` は凍結アーカイブ。追記しない)。

---

## Design change impact

新しい要件が来たら `docs/NAVIGATION.md` §Design change impact の表で ✅ 対象ドキュメントを
確認し、コード変更後に更新してから commit する。非自明・不可逆な設計選択は新 ADR +
`docs/adr/README.md` インデックス更新。

## 状態台帳 (核 §1.4 の累積器)

核 §1.4 の閾値判定に使う**状態台帳の正本は `docs/STATE_LEDGER.md`**
(このファイルは名指しするだけ — 表を複製しない, §1.1)。

status・flag・mode・lifecycle・**存在 (基数 0/1/N)** に触る変更は、コードと同じ
コミットで台帳の行を追加・更新する。閾値未満でも記録する — 記録しなければ累積せず、
判定がプロンプト単位に退化して閾値が永遠に跨がれない。累積の結果 3 状態以上に
なった実体は、クラスを書く前に状態機械を設計し `docs/STATE_TRANSITIONS.md` に節を起こす。

`mode` / `status` は状態として認識されるが **「0 個」「N 個」は状態に見えない**
(**原則 #31**) — 台帳の基数列はそのための欄なので必ず埋める (ADR-090 の欠陥はここが
空だったこと)。同じ盲点はコードの外にも出る: 検査を書くときは *在るもの* を辿らず
**必要な種別を列挙して個数を検査**する (`.gsn` の支えの無い goal → `pnpm test:gsn`)。

## After fixing a bug

commit 前に三問を順に問う (核 §1.2 / 原則 #19):

- **Q1 — Rule missing?** 暗黙ルールの欠落が原因なら → `docs/code_contracts/*.md` detail に
  追記し、`docs/CODE_CONTRACTS.md` index の行を更新。迷ったら足す。
- **Q2 — Pattern repeating?** 同じ根本価値の違反が **2+ の無関係な文脈**にあれば →
  `docs/PHILOSOPHY.md` の原則を追加/研磨 (+ `.claude/rules/10-principles.md` の該当行)。
  1 文脈のみなら PHILOSOPHY の **Yellow Cards** 表に行を足す (2 例目で昇格)。
- **Q3 — Where is it asked?** そのルールは**書く瞬間にどこで問われるか**を名指しする。
  答えが「誰も開かない散文」なら、成果物は文書の行ではなく**チェック**である:
  テスト (`src/**/*.test.js` は glob 実行なので置くだけで走る) / CI ステップ /
  `.claude/hooks/` の書き込み時 hook のいずれかに降ろす。Q1・Q2 だけだと文書が
  太り続け、原則を引き当てるコストが上がって守られなさが悪化する (希釈)。

## Development commands

```bash
pnpm install   # install dependencies
pnpm dev       # dev server → http://localhost:5173
pnpm build     # production build → dist/
pnpm preview   # preview production build
```

バックエンド (grasp-search) を含むフルスタック:

```bash
cd core && uv sync --extra dev --extra serve   # 初回のみ (Python は uv 管理)
pnpm dev:stack                            # コアAPI (4001) + BFF (3001) + vite (5173) — grasp を触るならこれ
pnpm dev:all                              # BFF + vite のみ (コアAPI を上げないので grasp は 503)
cd core && uv run python -m easy_extrude_core.api  # コアAPI 単体 (4001 = BFF upstream 既定)
pnpm test:core                            # core の pytest (契約準拠テスト含む)
```

当事者が実際に触って値を獲得する手順と記録様式は `docs/dogfooding/README.md`。

コアAPI の URL/認証は env 注入 (`GRASP_SEARCH_URL` / `GRASP_API_INTERNAL_TOKEN`) —
repo に焼かない (ADR-076)。

## World coordinate system

**ROS world frame** (+X forward, +Y left, +Z up). Right-handed. Matches ROS REP-103.
Three.js `camera.up = (0,0,1)`. XY plane (Z=0) is the ground plane.

## モーション・アイデンティティ

演出の方向性の正本 (ADR-166 M2、2026-10-12 当事者合意)。新しい演出・作り直す演出はすべてこの 5 軸に
従う — 演出ごとに方向を選び直さない (ADR-166 §力学: 古く見えた原因はここが一度も決まらなかったこと)。
品質ゲート 5 条件と原則 #30 の Tier は `.claude/skills/animation-fx` のまま。採点表は `docs/motion/inventory.md`。
機械が問う所 = `src/MotionIdentity.test.js` (節と 5 軸の存在・曲線の語彙・CSS 既定曲線の禁止 — キーワードを書く形も曲線を書かない形も 0、ADR-166 M4d4)。

| 軸 | 決定 | 正本 (値) |
|---|---|---|
| **アトモスフィア** | **Studio 型の作業セル** — フォグ・ダスト無し。背景は作業のある所が明るい放射グラデ、セルの床に**舞台の光**の光だまり (ゆっくり呼吸)。グリッドは事実なので残す。光源は**ちょうど 1 つ** — 床の光だまりも、M3 の床の光の注釈も、**シーンを照らす光**も同じ光 (斜め後ろ上からのキーが本物の影を床へ落とし、補助は弱い天空光だけ — M6。補助光がキーを上回ると影と面の明るさが食い違う) | `StageMath.STAGE_LIGHT` / `BACKDROP` |
| **イージング族** | 役割で引く: 位置・大きさ = `land` (outExpo)、不透明度・色 = `fade` (outQuad)、退場 = `exit` (inCubic)、待機の往復 = `loop` (inOutSine)、オーバーシュートは `spring` (outBack) の **1 か所だけ** (押下の戻り・ポップオーバーの出現)。CSS 既定の `ease` 系は使わない | `tokens.js` `EASING` (DOM) / `MotionMath` (3D) |
| **時間スケール** | **きびきび** — 操作への応答は 300ms 以内、マクロ演出は起動の 1 回 (1.8s) だけ、待機ループは 2〜6s 周期で**待機の時計 (20fps 刻み — `idleClock`) を読む** (ADR-166 M7: 絵が変わらないフレームは描かないので、待つだけの物が GPU を 60fps で回さない)。頻度が高い操作ほど短く | `tokens.js` `DURATION` |
| **振付パターン** | 位相は**同一性から**導く (ADR-093 D1 — N 個が lockstep しない)。スタッガーは**触った点からの距離順** (放射状 — 原因の場所を順序で言う) | `MapVisualMath.phaseFor` ほか |
| **3色システム** | 地 = グラファイト寄りの紺 (`backdropCenter`→`backdropEdge`, `grid*`)、強調 = `accent` #ff7d2e の 1 色だけ (ADR-100 — 新しい強調色を足さない)、光 = 舞台の光 (暖色寄りの白 `stageLight`) | `tokens.js` `COLOR` |

**コード変更前に `docs/CODE_CONTRACTS.md` の該当セクションを読むこと**（自動ロードしない —
index 表で該当領域を特定し、detail ファイル `docs/code_contracts/*.md` を必要分だけ読む）。

## Notes for changes

- `vite.config.js` `base` must match the repo name (`/easy-extrude/`)
- Three.js addons must be imported from `three/addons/...`
- WASM build lanes are **not** needed for `pnpm build` (= `vite build` only; both lanes ship committed artifacts in `src/engine/`, and CI/deploy consume those artifacts — ADR-064 Phase 1, ADR-053 §11). To regenerate them run `pnpm setup:toolchain` once (installs wasm-pack + Emscripten SDK + inits `robotics-wasm/vendor` submodules), then `pnpm build:full` (Rust wasm regen + vite build) or the individual lanes `pnpm build:wasm` (Rust) / `pnpm build:robotics-wasm` (C++ KDL+ruckig → `src/engine/robotics-wasm/`). On a fresh clone run `git submodule update --init --recursive` before the C++ build. Editing a lane's sources without regenerating fails CI: each artifact directory carries a `SOURCE_STAMP.json` the build scripts write, and `pnpm test:wasm-freshness` compares it (never hand-edit the stamp).
- The neutral I/O contract `@easy-extrude/grasp-contract` lives **in-repo** at `packages/grasp-contract` (a pnpm-workspace package the BFF depends on as `workspace:*` — absorbed from the former git submodule, ADR-082; no submodule init needed for it anymore). The BFF only *derives* from it: `pnpm --filter easy-extrude-bff run gen:contract-types` regenerates the committed `.d.ts` from the schema, and `pnpm test:contract` runs the conformance + contractVersion-drift tests. Editing the contract is a deliberate versioned act: change the schema together with a `contractVersion` bump in the same PR (CI `contract-wall` fails otherwise).

設計原則: 蒸留ダイジェストは `.claude/rules/10-principles.md`(kernel 統合済み 2026-07-19、
常時 load)。正本 (全文・事例・Yellow Cards) は `docs/PHILOSOPHY.md` — 原則番号 #N の
詳細が要るときだけ該当節を読む。

