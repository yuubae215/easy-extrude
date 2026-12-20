# 193. 変数はどのパネルでも同じ語で立ち位置を言い、決める行へ 1 押しで着く

- Status: Accepted (2026-12-20 — Issue #483 の追記「パネルの間を行き来できない」を、Issue の案どおりに直した。当事者が PR #517 の作成を頼んだ。D4 のデスクトップ側だけ Issue の案と違う形 (開かずにタブが名指す) なので、そこは論証木の判断待ち `DesktopDoesNotOpenOnMatrixSelect` として残す — ADR-192 の `NoFormAddsACheck` と同じ形)
- Date: 2026-12-20
- Deciders: yuubae215 (要件 — Issue #483 の 12/14 の追記と、それを確かめる手順 Issue #514), Claude (起票)
- 状態台帳: `docs/STATE_LEDGER.md` に「変数の立ち位置」と「Properties で待っている選択」の行を足した
- Retires: なし
- Supersedes / Superseded by: なし

## Context — Goal と力学

### Goal (性質)

> **衝突中の変数を、どのパネルから見ても同じものと分かり、決める場所へ迷わず着いて、決着したことが全部のパネルで分かる。**

### 力学

1. **同じ変数が別の語で出る。** 左の Document タブは何も言わない。Matrix は `conflict` / `proposed`
   (見出しは `v_` を外して 78px で切る)。Properties は `No overlap` / `◐ awaiting approval` / `✓ resolved by`。
2. **決める場所へ行けない。** Properties の `Resolve conflicts ▸` (ADR-192 D3) は `enterNegotiation()` を
   呼ぶだけで、要件パネルが既に開いていると何もしない。開いても始まりのタブは Questions のことがあり、
   変数の行は画面の外にある。
3. **Matrix で選んでも何も起きないように見える。** 選ぶと Properties が切り替わるが、閉じている。
   デスクトップは右端のタブが名指す (ADR-190)。スマホにはタブが無い。
4. **Document タブで手を付ける順が分からない。** どの変数が衝突中かを、要件パネルを開かないと知れない。

## Decision

- **D1 — 変数の立ち位置は 1 つの表の語で言う。** `src/view/VariableStanding.js` に 4 つの立ち位置
  (`in conflict` ✕ / `awaiting approval` ◐ / `resolved` ✓ / `no conflict` ·) と色を置き、読みは
  `isSettled` を通す (提案だけの Decision を決着と読まない — #483)。Document タブ・Properties・Matrix
  (凡例・行の要約) はこの表から語を引く。未宣言の立ち位置は throw。3 つのファイルが表を import し、
  語を手で書かないことをテストが問う。
- **D2 — Document タブの行が立ち位置を言い、決める数を数える。** 各行の右に立ち位置。決めることが
  残る行 (衝突中・承認待ち) では語がボタンで、押すと D3 の動詞で要件パネルのその行へ。見出しは
  「N variables to decide」— Matrix タブのバッジと同じ関数 (`openVariableCount`) で数えるので食い違わない。
  要件パネルの上の行も、段の数の後ろに同じ語で同じ数を言う。
  立ち位置は文書の縁 (`_refreshDocReadModels`) で導き、要件パネルが閉じていても在る。変数の一覧と
  同じ 1 回の書き込みで置く。
- **D3 — 変数をその行へ連れて行く動詞は 1 つ。** `openVariableInRequirements(ref)`: 閉じていれば開き、
  領域の編集 (Matrix の無いモード) からは移り、ほかのタブからは Matrix へ切り替え、変数を選び
  (切り替えではない — もう一度押しても外れない)、その行を画面に入れる。Properties の
  `Resolve conflicts ▸` と Document タブのボタンが呼ぶ。Matrix の見出しは ref をそのまま (`v_` を
  外さず、切らない) 書く。Properties の見出しは貼り付く — パネルを下までスクロールして押したあとも
  閉じるボタンが見える。決着した変数の Properties は「承認された。ここで決めることは残っていない」と言う。
- **D4 — Matrix で選んだものが、閉じた Properties で待っていると見える。** デスクトップは右端の
  タブが名指す (ADR-190 のまま — 開かない)。スマホはヘッダーの Properties ボタンに点が付き、
  ホバーとテストに対象の名前を出す。対象はタブと同じ `propertiesTabSubject`。

## Consequences

- Multi-party Conflict を読むと、Document タブに `v_camera_standoff ◐ awaiting approval ▸` が並び、
  見出しが「1 variable to decide」と言う。押すと要件パネルが Matrix で開き、その行が選ばれて見える。
- 承認すると、3 つのパネルが同時に `✓ resolved` に変わり、Document タブの数が減る。
- スマホで Matrix の見出しを押すと、Properties ボタンに点が付く。

## 正直な限界

- **要件パネルの上の行は別のものを数える。** 上の行は「解消の段」(R6 の衝突 + R7 の交渉クラスタ) を
  数える。クラスタは変数 1 つに属さないので、変数の数とは一致しない。同じ画面に 2 つの数が並んでも
  迷わないよう (PR #517 のレビュー)、上の行は名詞 (`resolution steps`) を言い、変数が残る間は
  Document タブと同じ語の変数の数を後ろに足す (`2 of 2 resolution steps awaiting approval · 1 variable
  to decide` — `variablesToDecideWords` の 1 か所)。Issue #514 の「上の行の件数と合う」は、この後ろの
  数と合うことで読む。
- **デスクトップは選んでも開かない (D4)。** Issue #483 の案は「閉じていれば開く」だった。開くと 3D の
  右 200px を毎回覆うので、ADR-190 のタブが名指す形を残した。開く形にするかは当事者の判断待ち。
- **Checks の段から check を足し始めることはまだできない。** #514 の行き止まり 2 は ADR-192 の判断待ち
  (`NoFormAddsACheck`、満期 2027-01-31) に掛かる。ここでは扱わない。
- 役割の名前 (Matrix の列見出しが `robot_engineer` を `robot` と書く) と、3 つのパネルを同時に開いた
  ときの 3D の狭さは、#483 の別の項目として残す。

## 検証

goal ごとの支えの正本は論証木 `docs/gsn/adr-193-a-variable-reads-the-same-in-every-panel-and-leads-to-its-row.gsn` (事業木では p_reach の `ThePanelForTheSelectionCanBeFound` に吊る)。

- `src/view/VariableStanding.test.js` — 4 つの立ち位置と `isSettled` を通る読み、未宣言で throw、
  決める数の数え方、3 つのパネルが表から語を引くこと。
- `e2e/dead-ends.spec.js` — 3 つのパネルで同じ語、Matrix の見出しが ref のまま、Document タブの数と
  Matrix のバッジが同じ。Document タブと Properties から閉じた状態・別のタブからその行へ着き、行が
  画面に入る。承認で 3 つが変わり Properties が「残っていない」と言う。閉じたタブが Matrix の選択を名指す。
- `e2e/dead-ends-phone.spec.js` — タップ 1 回でその行へ、着いたあとも閉じるボタンが見える。Matrix で
  選ぶと Properties ボタンに点が付き、開くと消える。
