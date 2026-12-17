---
name: adr
description: >
  Use whenever the user wants to write, draft, propose, update, accept, or supersede
  an Architecture Decision Record (ADR) — i.e. to record an architecture/design decision
  and its rationale, capture why an approach was chosen, or document a tradeoff.
  Triggers on: "ADR", "architecture decision", "decision record", "record this decision",
  "なぜこの設計か残す", "設計判断を記録", "意思決定記録", supersede / deprecate an existing ADR.
  Do NOT use for general code edits or for non-decision docs (README, design overview).
---

# ADR authoring

ADR は不変核 §1.2「正当化の鎖」(GSN)を文書として物質化したもの。対応:
Context = **Goal / 力学**、Decision = **Strategy**、Consequences = **Evidence + tradeoff**。
かつ §4「設計された契約」チャネルの版管理成果物。

## 書く前に(設計判断の規律を先に通す)
1. **Goal へ持ち上げる(§1.2)。** 要件が解の形(「キューで」「マイクロサービスで」)で
   来ていたら、達成したい *性質* に戻してから選択肢を並べる。より安い解があり得る。
2. **関係するレンズを当てる(§1.3–1.4 / 核 §3 のトリガ)。** 少なくとも:
   - グラフ: この決定の blast radius(波及するノード/契約)。
   - 層 + 契約: どの境界の契約を変える/新設するか。
   - 黒箱: 影響コンポーネントの 入力→出力・不変条件は保たれるか。
   - 様態: 関わるフローは BPMN(逐次)か CMMN(事象駆動)か。
   - 状態機械(§1.4): 関わる実体に lifecycle/mode があるなら、状態・遷移・禁止遷移を
     クラスより先に。決定が状態設計を含むなら ADR 本文にも残す。
3. **真実の源は一つ(§1.1)。** 1 ADR = 1 決定。既存決定を覆すなら新規 ADR を起こし、
   旧 ADR の Status を `Superseded by ADR-NNNN` にして相互リンクする。履歴は書き換えない。
4. **証拠を具体に(§1.2 / §5)。** Consequences の検証欄は主張でなく test / bench /
   proof / 参照で埋める。埋まらない判断は Proposed 止まりにし、欠落を明示する。
5. **ADR を起票するなら GSN も起こす(無条件)。** → 下記 §GSN 併設。

## GSN 併設(起票と同じ PR で。規律の正本はここ)

ADR を新規に起こすときは、**同じ PR で `docs/gsn/<adr-slug>.gsn` に論証木を起こす。**
「証拠が未来形かどうか」で判断しない — 核側の GSN 起動はもともと条件付き
(§3 の「Evidence が大半未来形なら」行 → canonical 2026-07-28 版で §1.2 の
「assurance 級ならエスカレーション」へ統合)だが、ADR ではここで**無条件化する**。

理由(この条文自身が生んだ実例が ADR-094): 実装前 ADR の Evidence は定義上ほぼ全部が
未来形で、「1 イテレーションで閉じる見込み」は**書いた本人の見込みでしかない**。
散文の「検証」節は goal ごとの支えの有無を持たないので、未着手の枝と完了した枝が
同じ顔で並ぶ(原則 #31 — 不在は検査対象のノードを持たない)。条件を書き手の自己申告に
置くと、条件は満たされていても発動しない。

- **骨格は固定 (`schema-adr`)。** top goal は ADR が動かす利益の式の項、その下は確かめ方・一般性・
  折り合いの 3 本で、段・決定・残しと 1 対 1。計算を含む ADR は一般性を論理と計算機に分ける。
  正本は gsn-meta-framework の `references/adr-tree-schema.md`、検査は `gsn_tool.py lint` (ADR-177)。
- **残しは登録簿と双方向に対応させる。** 木の `def-NNN` = 登録簿の行で ticket がこの ADR のもの。
  登録簿の行を消す (決着させる) commit で、木の goal も消すか `accepted-break` に移す — lint がそこで落ちる。
- **段の工数は見積と実績の対。** 起票時に見積を書く (`見積 記録なし` は新しい木では通らない)。
- 支えの無い goal は `support-exploring`(証拠予定を名指しした `assumption` を 1 つ以上持つ)
  か `support-unexplored` を**宣言必須**。`pnpm test:gsn` が未宣言の 0 を落とす。
- **事業木へは起票と同じ PR で吊る (ADR-153)。** `docs/gsn/profit-growth.gsn` の、この ADR が
  動かす利益の式の項 (context `ProfitFormula`) の goal の下に `solution Adr<NNN>Tree` を 1 つ足し、
  `artifacts` に木のパスを書く。Proposed でも吊る — solution は goal を増やさないので事業木の
  `ToBeDeveloped` は増えず、成熟度は木の側の state が持つ (最上位の state は手で書かず、ADR の Status と未決の枝から導く — ADR-187、`node scripts/check-gsn-debt.mjs --fix-state`)。**ちょうど 1 回**(主たる寄与先 1 つ。
  副次的な寄与は木の側の `context` に書く)。吊り先の項が無いときは木を吊らずに置くのではなく、
  式を 1 段分解して項を足す。`pnpm test:gsn-debt` の G5 が吊られていない木・二重に吊られた木を落とす
  (2026-09-26 までは「保留してよい」とし、57 本中 52 本が吊られないまま溜まった)。
  木の top goal の `labels` には **`term-<項>` と `change-<変更の種類>` を 1 つずつ**書く。G6 が
  吊り先の goal の `term-*` / `admits-*` と突き合わせる (語彙は事業木のタグが正本 — 例: 画面の語りを
  変えた ADR は `change-presentation` で、`admits-presentation` を持つ p_operate 系の goal にしか吊れない)。
- ADR 本文の「検証(証拠)」節から `.gsn` を名指しする。**goal ごとの支えの正本は `.gsn`
  側**で、ADR は入口だけを持つ(第二の源にしない — 核 §1.1)。
- 作成は gsn-meta-framework(様式は `references/dsl-output.md`)、鮮度更新は gsn-maintain。
  仮説の反証・修正は木に記録する。**`pnpm test:gsn` が緑になるまで直してから commit。**

## 置き場所・命名
- パス: `docs/adr/NNNN-kebab-title.md`(NNNN は 4 桁ゼロ詰め連番)。
- 既存の最大番号 +1 を採番(`ls docs/adr/` で確認)。`docs/adr/` が無ければ作る。
- 索引 `docs/adr/README.md` があれば 1 行追記。プロジェクト CLAUDE.md の Goal ツリーから
  対応する G に ADR 番号を紐付けると §1.2 の鎖が辿れる。

## Status ライフサイクル
`Proposed → Accepted → (Superseded by ADR-NNNN | Deprecated)`
新規作成時の既定は **Proposed**。ユーザが採択を明言したら Accepted。
**実装者は PR で Accepted と書いてよい。当事者のマージをもって採択とする** (PR #502 で当事者が決めた運用 —
Proposed に戻してマージ後に書き換える手間と、その書き忘れによるずれを作らない)。

## `Retires:` — この ADR が殺すもの(ADR-125。**ADR-125 以降は必須**)

**必ず問うこと: この決定が効いたとき、何が消えていなければならないか。**

- 書式: `- Retires: なし — <理由>` または
  `- Retires: PATH:<path> · GREP:<path>::<regex>`(番地は登録簿の満期 trigger と同じ語彙)。
- **「消すものが無い」も宣言である**(既定値で埋めない — 原則 #31)。欄が無いと CI が落ちる。
- 発火は **Status 遷移**で両方向を問う: `Accepted` なら指す先は**在ってはならず**、
  `Proposed`/`Draft` なら**在らねばならない**(退役の腐敗は違反を見逃すのではなく緑を出す)。
- **Accepted の時点で消せないものは退役ではなく残し。** `docs/DEFERRAL_LEDGER.md` の
  行へ降ろし `Retires:` からは外す(`Retires:` は履行済みの義務の記録へ収束させる)。
- 発火事象がまだ ADR として存在しない(「Phase N が完成したら」)ときは、登録簿の行にし
  満期を「その ADR が起票されたとき」にする — 書く人が `Retires:` を書く(ADR-125 D4)。

なぜ ADR 側なのか: 観測した条件つき退役 5 例はすべて義務が**消される側**に散文で
書かれており、条件が来た日に誰もそこを読み返さなかった。**義務は、それを発火させる
事象の側に置く**(原則 #32)。

## 表現(三位一体 / 核 §0)
ADR は証明の文書化。テキストだけで書かない — 該当する側面があれば必ず添える:
- 図: Context の位置づけ(層・グラフ上のどこか)や Decision が変える構造・遷移を
  Mermaid で本文に埋める(状態が絡めば stateDiagram)。
- 式: 性能予算・容量・周期・不変条件など量的関係は式・不等式で明示する
  (例: T_loop ≤ 10ms, N_retry × T_backoff < T_timeout)。
正準の置き場は §1.1 に従う(既に docs/ に正準図があるなら再掲せず参照)。

## テンプレート(これを埋めて出力する)

```markdown
# NNNN. <decision title>

- Status: Proposed
- Date: YYYY-MM-DD
- Deciders: <names / roles>
- Retires: <なし — 理由 / PATH:<path> · GREP:<path>::<regex>>
- Supersedes / Superseded by: <ADR-XXXX / なし>

## Context — Goal と力学(§1.2 Goal)
達成したい性質を *解でなく性質* で書く。制約・力学・前提。
この決定がグラフ/層マップ上のどこに位置するか。

## Options considered
- A: <案>  — tradeoff: <…>
- B: <案>  — tradeoff: <…>
- C: <do nothing / 現状維持>  — tradeoff: <…>

## Decision — Strategy(§1.2 Strategy)
選んだ案。Goal をどう達成するか。変える/新設する契約があれば明記。

## Consequences — Evidence と tradeoff(§1.2 Evidence)
- 肯定的: <…>
- 受け入れるコスト / 否定的: <…>
- 検証(証拠): <test / bench / proof / 参照。主張は不可>
- 波及(blast radius): <影響するノード・契約>

## Lens notes(任意)
適用した構造レンズと所見。様態判定(BPMN/CMMN)の根拠など。
```

## 出力後
- 新規/更新した ADR ファイルを提示し、Status と番号を一言添える。
- Accepted で実装を伴う場合のみ、別途コードへ進む(ADR だけのセッションでは進めない)。
