# 194. スマホの要件パネルに読む余地があり、テンプレートは 3D に何を出すかを言い、Not clear は通らなかった check へ着く

- Status: Accepted (2026-12-20 — 当事者が #514 の手順をスマホで試した指摘を、当事者の頼みで 1 つの PR にまとめて直した。D1 でスマホの Add が要件パネルを開いている間は出ない点は、論証木の判断待ち `PhoneHidesAddWhileThePanelIsOpen` として残す)
- Date: 2026-12-20
- Deciders: yuubae215 (要件 — #514 をスマホで試した 2026-12-20 の指摘 6 つ), Claude (起票)
- 状態台帳: `docs/STATE_LEDGER.md` の「操作ツールバーの出方」に `yielded` を足し、「check の判定の一覧」と「check の一覧を開く頼み」の行を足した
- Retires: なし
- Supersedes / Superseded by: なし

## Context — Goal と力学

### Goal (性質)

> **スマホで要件パネルを開いても読む余地があり、テンプレートを読んで 3D に何も出なくても理由が分かり、`Not clear` を押すと通らなかった check とその理由が見える。**

### 力学 (当事者がスマホで #514 を試した指摘、2026-12-20)

1. **要件パネルが 1 項目ぶんしか見えない。** スマホの要件パネルは 220px。見出し (ファイル名が 2 行)、
   カウンタの凡例 (2 行)、タブ、上の行で埋まり、中身は 1 段落ほど。下では要件パネルで使わない
   Add / Grab / Edit / Delete / Stack の列が 60px を取る。
2. **Why の右のタブが見切れて、押せない。** タブの列は横に流れず、`Overview` が画面の外に切れる。
3. **ファイル名に `(ADR-049)` が出る。** 見本ファイルの `meta.name` が開発の札を持っていた。
4. **テンプレートによって 3D に出たり出なかったりする。** Simple は 3D の物が 0 個、Multi-party は
   取付域 1 つ、Robotics は 8 個。どこにも書いていないので、Simple を読んだあとの何も無い 3D が
   「3D が出なくなった」と読めた (実際に当事者は検証を止めた)。
5. **`Not clear` のボタンが Questions に着く。** `Open the requirements panel` は要件パネルを開くだけで、
   要件パネルには check が 1 つも出ない。通らなかった check と理由は左上の HUD を開いたときだけ見える。
6. **要件パネルを閉じると、HUD の中身が「check が無い」と言う。** `contextEnd` が check の一覧を空にし、
   HUD の見出し (別の書き手) は `Not clear` のまま — 開くと "declares no checks" と食い違った
   (この PR で見つけた。ADR-105 D4 / ADR-111 と同じ形の 3 度目)。

## Decision

- **D1 — スマホで要件パネルが開いているあいだ、操作の列は要件パネルに高さを譲る。** ツールバーの出方
  (`ToolbarPresence`) に `yielded` を足す: 狭いレイアウト × 場が開いている × 今の列が出口ではない。
  譲った列は描かれず、その 60px を場が受け取る (`floorHeight` 220 → 280)。3D の見える高さも端の
  パネルの位置も変わらない。**出口の列 (Confirm / Cancel) は譲らない** — Grab の途中で要件パネルが
  開いていても確定できる (原則 #14)。広いレイアウトは変えない。
- **D2 — 要件パネルの見出しとタブは、狭くても全部に届く。** タブの列は横にスクロールする。スマホでは
  ファイル名を 1 行に収め、全体は title に置く。見本の 4 ファイルの名前は、テンプレート一覧のカードの
  名前と同じにする (`Robot Cell — Simple` …)。札 (`ADR-` / `Phase`) を持たないことをテストが問う。
- **D3 — テンプレートは 3D に何を出すかを言う。** 数はコンパイル済みのレイアウトの実体の数
  (`LayoutPresence.layoutCountOf`)。カードは「No 3D layout — requirements only」/「3D: 8 things to show」。
  読み込んだファイルにレイアウトが無く、シーンも空のとき、3D の中央上に「Nothing to show in 3D — この
  ファイルにはレイアウトが無い。要件は下のパネル」と出す (クリックは取らない)。手で足した物があれば
  出さない。+ Add の在り処は Add の列の出方から引く (`noLayoutNote(toolbar)`): スマホで列が要件パネルに
  譲っている (D1) あいだは「要件パネルを閉じると + Add が戻る」と言う — 描かれていない列を指さない
  (PR #519 のレビュー)。
- **D4 — `Not clear` は通らなかった check とその理由へ着く。** 行き先は 1 つ: check の判定を描く唯一の
  場所である HUD の引き出し。`Show what did not pass` (HUD と Properties の Checks の段の両方) が
  `showFailingChecks` で引き出しを開く頼み (`{tick}`) を出し、開閉は HUD が持つ (ADR-062 §2)。待ちの
  check は「Answer it on the Questions tab ▸」で、要件パネルのどの状態からでも Questions へ着く
  (`openRequirementsTab` — ADR-193 の「連れて行く動詞」の契約)。author と領域ビュー (ghost) は要件の
  タブを描かないので、先に抜けてから開く (ghost は Matrix しか描かず、着くと空のパネルが残った —
  PR #519 のレビュー)。check の判定の一覧は文書の縁
  (`_refreshDocReadModels`) でだけ書き、要件パネルを閉じても消さない — 見出し (`checksSummary`) と
  同じ縁なので食い違わない。引き出しと `No checks yet` の文から内部の語 (`Acceptance verdicts`、
  `operands`、`acceptance list`) を外す。

## Consequences

- スマホで Multi-party を読むと、要件パネルは 280px になり、下に Add の列は出ない。閉じると列が戻る。
- タブの列を指で流すと `Overview` に届く。見出しは `Robot Cell — Multi-party Conflict` の 1 行。
- テンプレート一覧で、Simple のカードが「No 3D layout — requirements only」と言う。読むと 3D が理由を言う。
- Robotics の `Not clear` を押すと、左上の引き出しが開き、`a_fence_clearance … (3 short)` が見える。
  待ちの `a_gripper_env` の「Answer it」で Questions が開く。

## 正直な限界

- **スマホでは要件パネルを開いているあいだ Add が出ない (D1)。** 足すには要件パネルを閉じる。当事者の
  指摘 (「使わない Add ボタンが圧迫しているかも」) に沿ったが、要件パネルを見ながら物を足したい場面が
  あるかを当事者に聞き、足すことより「3dで意味を知りたくなるときはある」という答えだった (2026-12-29)。
  Add は出さないまま受け入れる (`PhoneHidesAddWhileThePanelIsOpen`)。
- **要件パネルの中には check が出ない。** 行き先は HUD の引き出しで、要件パネルに Checks のタブは
  戻さない (ADR-106 D3 が退役させた)。
- **check を足す手段は、この ADR では作っていない。** 「見えるか」「掴めるか」は ADR-197 D7 が足した。残りの種類は
  ファイルに書く。
- カウンタの凡例 (2 行) はスマホでも残る。要件パネルの見出しを詰めるのはここまで。
- Robotics の 3D はスマホの初めの視点で腕が左に切れる。#492 (スマホで 3D が狭い) に残す。
- 数値だけの質問を見て決める入力にする件は #518 に分けた。

## 検証

goal ごとの支えの正本は論証木 `docs/gsn/adr-194-the-phone-panel-has-room-and-not-clear-lands-on-what-failed.gsn` (事業木では p_reach の `ThePanelForTheSelectionCanBeFound` に吊る)。

- `src/view/ToolbarPresence.test.js` — 幅 × 入力 × 出口 × 場の開閉の 16 通り、出口は譲らない。
- `src/view/EdgeOccupancy.test.js` — 譲った 60px を場が受け取り、場の上端と端のパネルは動かない。
- `src/context/TemplateCatalog.test.js` — 見本の名前がカードと同じで、札を持たない。
- `src/view/LayoutPresence.test.js` — テンプレートごとの 3D の数 (0 / 1 / 2 / 8) と語、注記が出る条件。
- `e2e/phone-panel-room.spec.js` — 列が譲り閉じると戻る、要件パネル 280px、全部のタブに届く、名前が 1 行。
- `e2e/checks-landing.spec.js` — HUD と Properties から通らなかった check と理由へ、閉じた状態でも
  引き出しが空にならない、待ちの check から Questions へ (閉じた状態・別のタブから)、カードの語と 3D の注記。

- **追記 (2026-12-30, #618)**: 広いレイアウトのタッチ端末では、操作の列を操作のあいだだけでなく常に出す (`TOOLBAR.WIDE_TOUCH`)。D1 の「譲る」はスマホの幅のままで、広いレイアウトの列は譲らない。
