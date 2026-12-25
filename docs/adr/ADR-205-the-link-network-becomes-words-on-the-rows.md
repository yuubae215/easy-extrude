# 205. LINK NETWORK を左パネルにまとめて無くす — 載っている相手とつながりの相手は、行が名前で言う

- Status: Accepted (2026-12-25 — 当事者が 3 案から選んだ。実装済み)
- Date: 2026-12-25
- Deciders: yuubae215 (「LINK NETWORK は今となっては左パネルの階層図と違いが少ない」、案の選択), Claude (起票・実装)
- 状態台帳: `docs/STATE_LEDGER.md` の「左パネルの行の関係」を足し、LINK NETWORK の行を畳んだ
- Retires: PATH:src/view/LinkNetworkView.js · PATH:src/view/LinkNetworkLayout.js · GREP:src/store/uiStore.js::linkNetworkHeight · GREP:src/view/EdgeOccupancy.js::LEFT_CORNER_STACK
- Supersedes / Superseded by: ADR-048・ADR-094・ADR-167 (パネルごと)。ADR-168 S3 の「木の親は取り付け先」は、左パネルの入れ子 (固定) と行の文字 (支え) に移る

## Context — Goal と力学

### Goal (性質)

> **物が何に載り、何とつながっているかが、1 つの一覧で分かる。**

### 力学 (同梱の単腕ピック & プレース、1280×800 と 375×667、main dfe0092、2026-12-24)

1. **同じ階層が 2 か所にある。** #495 で左パネルが固定された物を入れ子にし、木はほぼ同じになった。
2. **LINK NETWORK だけが見せる事実は 2 つ。** 何の上に載っているか (3 件) と、つながりの相手 (弧 1 本)。左パネルは
   鎖の印だけで、相手の名前は Properties を開くと出る。
3. **操作は重なっている。** 行を押して選ぶことと畳むことだけで、どちらも左パネルでできる。
4. **スマホでは 3D の左下を 220×188px 覆う。** 図は枠より広く (392px)、横に動かさないと全体が見えない。

## Options considered

- **A (採用): 2 つの事実を左パネルの行に文字で足し、パネルを無くす。**
- **B: 残して、最初は畳んでおく。** 似た表示が 2 つある状態が続き、見出しだけでは中身が分からない。
- **C: 今のまま残す。** スマホで 3D を覆い続ける。

## Decision

- **D1 — 行は名前の下に相手を言う** (`view/RowRelations.js`)。支えは `resting on Workbench` (Properties の Relations と
  同じ語)、リンクは両端に `connects → Workbench` / `connects ← Power inlet`。支えの宣言が食い違う対は両端に
  `disputed` と言う (原則 #11)。物とその `Origin` は 1 つの物なので、`Origin` のリンクは物の行が言う — 畳んだままで見える。
- **D2 — 入れ子が言うことは繰り返さない。** 位置を受け取る相手の下に既に居るなら、そのリンクも支えも書かない。
  載っているだけの物は入れ子にしない: 左パネルの入れ子は「一緒に動く」という意味で、支えは動きを約束しない。
- **D3 — 1 行に出すのは 2 件まで、残りは数で言う** (`+N more`)。全部は行のツールチップと、行のメニューの見出しにある。
- **D4 — LINK NETWORK を消す。** 図のコード・左下の角の積み順・高さの報告が一緒に無くなり、左下はツアーカードだけになる。
  案内の話 (Context のデモ) のあいだ行が相手を言わないのは、種明かしの順を守るため。

## Consequences

- スマホの 3D から 220×188px の覆いが無くなる。構造を見るには `Scene` を 1 回押す。
- **払うもの:** 上から下への枝分かれの図 (ADR-167 で当事者が「一番見やすい」と選んだ形) が無くなる。載っている物の一覧は
  載せている側の行には出ず、載っている側の行がそれぞれ言う。

### 検証 (証拠)

- `src/view/RowRelations.test.js` — 0 件・両端・入れ子との重複・食い違い・消えた端・見本のシーン。
- `e2e/row-relations.spec.js` — 作業台を消して戻すことを 2 周、スマホで相手の名前が切れないこと。
- goal ごとの支えの正本は `docs/gsn/adr-205-the-link-network-becomes-words-on-the-rows.gsn`。
