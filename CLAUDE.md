# 🏛️ easy-extrude — Core Architecture & Meta Mental Model

Voxel-based 3D modeling app built with Three.js + Vite. Deployed to GitHub Pages.
For project structure, MVC design, and features see `README.md`.

このファイルと `.claude/rules/` は毎回読み込まれる。ここに置くのは、このリポジトリ固有の事実と、
Claude が既定では取らない振る舞いだけ。一般論・事例・経緯は名指しした文書へ置く (ADR-180。
字数の上限 = `src/AlwaysLoadedBudget.test.js`)。

## Constitutional Rules (read before any code change)

一般則は `.claude/rules/` にある。ここに書き写さない (§1.1)。このリポジトリ固有の写像だけを置く
(**番号で参照しない** — 名前で引く):

- **DDD Entity Core** — 設計の中心は `src/domain/` のドメイン実体。
- **MVC coordination** — Controller は薄く、入力イベントを Model/Service 呼び出しと
  View 更新へ翻訳するだけ。ビジネスロジックは Domain、描画は View。

## スコープ境界 (レイヤ境界)

このリポジトリは **フロント → 契約 → バックエンド** の 3 層 monorepo。レイヤ間の線を守る。

| レイヤ | 置き場所 | 責務 |
|--------|---------|------|
| フロント | `src/` (+ `schema/`, `examples/`) | ブラウザ 3D エディタ / Layout・Context DSL の公開スキーマ・コンパイラ・バリデータ / 決定的 core (`SynonymQuotient`・`CanonicalForm`) |
| 契約 | `packages/grasp-contract` (repo 内の中立正本 — ADR-082) | BFF ⇄ コアAPI の I/O JSON Schema + `contractVersion` (ADR-074) |
| バックエンド | `server/` (BFF) + `core/` (Python 判定エンジン + FastAPI, uv 管理) | 制約の **解法**: 候補生成 → ドメイン段階フィルタ (ADR-075/081) → 加重スコア (ADR-076)、propose-only レコメンドレーン (ADR-077)、bin-picking シーン層 (ADR-078)、判定基準の聞き取りレーン (ADR-165 D6) |

`templates/` は契約形式リクエストの受け入れフィクスチャ (`core/tests/test_templates.py` が消費)。
フロントの `examples/` (DSL のギャラリー種) とは別物。

- **越境は必ず HTTP + 契約。** `src/` から `core/` を import する経路は存在しない。フロントは DSL で
  `ik_solvable` 等の参照名を宣言し、結果を契約経由で受け取って表示する。
- **decide / propose の動詞境界 (ADR-056/077)。** 等価/対応を **決定** するのはフロントの決定的 core
  (同義語商 + 正規形シグネチャ + 構造 diff + exact-color reconcile)。embedding / 類似度で **提案・ランキング**
  するのは `core/recommendation/` の propose-only レーンで、真偽値を返さない。`QUOTIENT_TABLE` に行を
  足せばその語は決定的 core へ昇格する (正攻法の拡張点)。

## BFF と契約 (越境防止)

契約の正本は `packages/grasp-contract` の JSON Schema。BFF (TS) は型を *導出*
(`pnpm --filter easy-extrude-bff run gen:contract-types`)、`core/` の pydantic は準拠テストで縛る binding —
どちらも契約を定義・拡張しない (`pnpm test:contract`)。

- **response** 契約 (`*-response.schema.json`) を contractVersion bump なしで編集しようとしたら**中断**。
  変更は Schema + `contract-version.json` + 両側の導出/準拠テストを同一 PR で更新する版上げ行為としてのみ行う
  (CI `contract-wall` — ADR-082/074/084 §4)。
- **request** 側の optional 追加は版上げ不要 (ADR-083/084)。ただし `robot` 等の閉じたオブジェクトに足すなら
  スキーマ更新は要る (素通しできるのは `additionalProperties:true` の階層のみ)。
- ワイヤに載せるのは *ソルバが決定した事実* のみ (ADR-060 / 原則 #29)。score 層は閉、pose は kind 判別の
  有界 union。演出はクライアントで導出し、契約に `optional` 兄弟を生やさない。新しい姿勢表現は kind を
  1 つ足す = 版を上げる。

## AI 向けガード

計算の置き場所は **重さだけ**で決める (ADR-176)。話題の列挙では判定しない。

- **既定は `src/`。** コスト関数・重み・ヒューリスティックも区別せず書いてよい (印も付けない)。
- **重いと*実測でわかった*ものだけ `core/` へ。** わかった = 操作への応答が 300ms 超 / 操作中に 50ms 超の
  長いタスクが繰り返し出る / 端末で動かせない (メモリ・Python 専用ライブラリ)。予想では移さない。移す前に
  Web Worker や WASM レーン (`src/engine/`) で済むかを見る。既に `core/` に在る判定はそのまま。
- **両側に要るものは導出として置く** — 共有フィクスチャの準拠テストを同じ PR で
  (`fixtures/cross-language/` + `src/robotics/CrossLanguageDerivation.test.js`)。禁じるのは源が 2 つになること。
- フロントで出した答えはフロントの答えとして示し、エンジンの判定を名乗らない。判定は確率を使ってよい
  (閾値、モンテカルロなら試行数と乱数の種を宣言して決定的に — ADR-175 D5)。

**作業を中断**して促すのは次の 2 つ:
- 重いと**実測でわかった**計算を `src/` に足そうとしたとき → 「`core/` へ (越境は契約経由。先に Worker / WASM)」。
  予想だけでは中断しない。`core/` 内の解法実装は in-scope (ADR-075 の pure/副作用規律)。
- embedding / コーパス / 外部知による曖昧マッピングの提案・ランキングを `src/` の決定的 core に混ぜようと
  したとき → 「`core/recommendation/` の propose-only レーンの責務 (動詞境界 ADR-056/077)」。

## Document navigation

コード変更前に関連ドキュメントを引く。全索引は **`docs/NAVIGATION.md`** (毎回は読み込まない)。

| Topic | Read first |
|-------|-----------|
| 使っている計算・式・アルゴリズム | `docs/ALGORITHMS.md` |
| philosophy / 原則 #N / 原則ごとの写像 | `docs/PHILOSOPHY.md` (正本; ダイジェストは `.claude/rules/10-principles.md`) |
| architecture / design / why | `docs/ARCHITECTURE.md` → `docs/adr/README.md` (`/adr <topic>` で検索) |
| state machine / mode / FSM | `docs/STATE_LEDGER.md` → `docs/STATE_TRANSITIONS.md`, ADR-008/039 |
| screen / UI / layout | `docs/SCREEN_DESIGN.md`, `docs/LAYOUT_DESIGN.md` |
| 演出・アニメーション | `docs/motion/identity.md` (方向性の 5 軸の正本 — 新しい演出はすべて従う), `.claude/skills/animation-fx` |
| events / input | `docs/EVENTS.md` |
| concurrency / async | `docs/CONCURRENCY.md` |
| 実装ルール | `docs/CODE_CONTRACTS.md` (**コード変更前に該当 index 行 → detail を必要分だけ読む**) |
| WASM レーン・開発手順 | `.claude/DEVELOPMENT.md`, ADR-064 / ADR-053 §11 |

**`/whiteboard [作業]`** — 実装前の一拍俯瞰 (核 §2)。語彙の充足 (原則 #33) / Goal / 触る実体の状態表
(基数 0·1·N 込み) / 同一性の所有者 / blast radius / 検証の形 を、コードを書く前に出す。報告は
**リポジトリを見返さずに読める**形で出す (正本 `.claude/READABLE-OUTPUT.md`、問い所 `src/ReadableOutput.test.js`)。

### ADR の段の実装 — 俯瞰を先に出し、合意を待つ

ADR の段 (`S1b` / `M5b` / `PR2` …) の実装を頼まれたら、**コードを 1 行も書く前に** `/whiteboard` の
§0〜§6 を出し、**当事者の合意を待ってから**実装に入る。依頼が「進めてください」の 1 行でも同じ。
曖昧な決定の読み方・何から導出するか・既存の規律を外すかは段ごとに残り、当事者が決める
(2026-10-24 ADR-168 S1b の取り消しが先例 — `.claude/kernel-log.md`)。
問い所 = `.claude/hooks/stage-whiteboard-nudge.sh` (`src/StageWhiteboardNudge.test.js`)。

非自明・不可逆な設計選択は新 ADR + `docs/adr/README.md` の索引更新。新しい要件は
`docs/NAVIGATION.md` §Design change impact の ✅ 文書をコード変更後に更新してから commit する。
Orient は `git log --oneline -15` + `docs/adr/README.md` (`docs/SESSION_LOG.md` は凍結。追記しない)。

## 状態台帳 (核 §1.4 の累積器)

正本は **`docs/STATE_LEDGER.md`**。status・flag・mode・lifecycle・**存在 (基数 0/1/N)** に触る変更は、
コードと同じコミットで台帳の行を追加・更新する (閾値未満でも)。**基数列は必ず埋める** (原則 #31 —
ADR-090 の欠陥はここが空だったこと)。3 状態以上になった実体は、クラスより先に
`docs/STATE_TRANSITIONS.md` に状態機械の節を起こす。

## After fixing a bug

commit 前に三問を順に問う (原則 #19):

- **Q1 — Rule missing?** → `docs/code_contracts/*.md` に追記し、`docs/CODE_CONTRACTS.md` index を更新。
- **Q2 — Pattern repeating?** 2+ の無関係な文脈なら `docs/PHILOSOPHY.md` の原則を追加/研磨
  (+ ダイジェストの行)。1 文脈なら Yellow Cards に行を足す (2 例目で昇格)。
- **Q3 — Where is it asked?** そのルールが**書く瞬間にどこで問われるか**を名指しする。「誰も開かない散文」
  なら、成果物は文書の行ではなく**チェック** (テスト `src/**/*.test.js` / CI ステップ / `.claude/hooks/`)。

## Development commands

```bash
pnpm install   # install dependencies
pnpm dev       # dev server → http://localhost:5173
pnpm build     # production build → dist/ (vite build のみ。WASM は commit 済み成果物を使う)
pnpm preview   # preview production build
```

バックエンド (grasp-search) を含むフルスタック:

```bash
cd core && uv sync --extra dev --extra serve   # 初回のみ (Python は uv 管理)
pnpm dev:stack                            # コアAPI (4001) + BFF (3001) + vite (5173) — grasp を触るならこれ
pnpm dev:all                              # BFF + vite のみ (コアAPI を上げないので grasp は 503)
pnpm test:core                            # core の pytest (契約準拠テスト含む)
```

当事者が触って値を獲得する手順は `docs/dogfooding/README.md`。コアAPI の URL/認証は env 注入
(`GRASP_SEARCH_URL` / `GRASP_API_INTERNAL_TOKEN`) — repo に焼かない (ADR-076)。

## World coordinate system

**ROS world frame** (+X forward, +Y left, +Z up). Right-handed. Matches ROS REP-103.
Three.js `camera.up = (0,0,1)`. XY plane (Z=0) is the ground plane.

## Notes for changes

- `vite.config.js` `base` must match the repo name (`/easy-extrude/`)
- Three.js addons must be imported from `three/addons/...`
- WASM レーンの source を編集したら成果物を再生成する (`pnpm build:wasm` / `pnpm build:robotics-wasm`、
  初回は `pnpm setup:toolchain`)。`SOURCE_STAMP.json` は手で編集しない (`pnpm test:wasm-freshness` が問う)。
