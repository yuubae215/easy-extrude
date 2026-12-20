# 192. Properties は 4 つの群に畳め、行き止まりが無い — 検査を 2 番目に、衝突は決める場所へ

- Status: Accepted (2026-12-20 — 当事者が「4 群・Checks を 2 番目」と「形と検査が開・状態を覚える」を選び、行き止まりは Issue の案どおりとした)
- Date: 2026-12-20
- Deciders: yuubae215 (要件 — Issue #496 の 3 つ目の塊「並び順と量」と 4 つ目の塊「行き止まり」。群の分け方と既定の開閉を 3 つの案から選んだ), Claude (起票)
- 状態台帳: `docs/STATE_LEDGER.md` に「Properties の群の開閉」の行を足した (群ごとに 2 状態 × 4、群の数は本体の種から導出)
- Retires: なし
- Supersedes / Superseded by: なし

## Context — Goal と力学

### Goal (性質)

> **Properties で、今の作業に要る段がすぐ見つかり、知りたいことの次の一手へそこから進める。**

### 力学

1. **1 列に全部。** 物を選ぶと Name → Location → Size → IFC class → … → Description と並び、その下に
   Checks、Relations、grasp の結果が続く。幅 200px の 1 列で折りたたみが無く、よく使う Checks ほど下にある。
2. **衝突で手が止まる。** 変数を選ぶと衝突中であることと「◐ awaiting approval」を出すが、決める場所
   (要件パネル) への道が無い。
3. **出口が嘘をつく。** 検査が無いときの文は「Guided intake で足す」と言い、ボタンは要件パネルを開いた。
   実際には、アプリのどのフォームも検査 (ファイルの `acceptance`) を足せない。

## Decision

- **D1 — 4 つの群、検査を 2 番目に。** 物の本体は名前の下に「Shape & position (位置・大きさ・形の
  スライダー)」→「Checks (検査・把持の探索)」→「Relations (ゾーンの持ち主と重なり・リンク・フレーム・
  宣言された関係)」→「Declarations (IFC class・place type・質量・flow node・説明)」。群と順は
  `src/view/PropertiesGroups.js` の 1 表。物でない本体 (フレーム・リンク・変数・関係) は本体を上に置き、
  常設の 2 群 (検査・関係 — ADR-110 D2 / ADR-168 S1b) を続ける。種ごとの群は宣言表で、未宣言の種で
  throw し、`setNPanelData` が書く種がすべて表に在ることをテストが数える (原則 #31)。
  ゾーンの持ち主は同じ群で選ぶ「話し手」の名で宣言するので、ゾーンは関係の群に置く — 別の群に
  分けると、片方を畳んだとき「話し手を選べ」と言う文の行き先が畳まれる (作る途中で e2e が見つけた)。
- **D2 — 形と検査は最初から開き、畳んだ状態を覚える。** 開閉は表示の設定として
  `localStorage.ee_properties_groups` に置き、次の選択でも再読み込み後もそのまま。閉じた群の見出しは
  中身を列挙する (`IFC class · place type · mass · …`) — 畳んだ群は隠れた群ではない (原則 #11)。
  読めない・壊れた・未知の値は既定として読む。
- **D3 — 衝突中の変数は決める場所へ。** 衝突の節に「Resolve conflicts ▸」(対訳表の語) を置き、
  要件パネルを開く。変数は選ばれたままなので、パネルはその行で開く。
- **D4 — 検査の出口は本当の行き先を言い、文言と行き先を同じ行に置く。** 検査が無いときの文は
  「検査はファイルの acceptance に書く。アプリにはまだフォームが無い」と言い、ボタンはファイルを
  保存する。検査の種ごとの宣言 (`CHECKS_DECLARATION`) に `exitCallback` を足し、Properties と画面の
  検査表示はそこから行き先を読む (種ごとの三項演算子を消した)。文言と行き先の片方だけの種は
  テストが落とす。
  - 作る途中の欠陥: 要件ファイルの保存が、名前に em dash を含むと Chromium で `download` (拡張子なし)
    になっていた。ブラウザへファイルを渡すのを `BrowserDownload.downloadBlob` の 1 か所にし、名前を
    ASCII に畳む (`downloadBaseName`)。`.download =` を書くのはそこだけ、と census が問う。

## Consequences

- Cube を選ぶと 4 つの群の見出しが並び、形と検査が開いている。Declarations は閉じたまま中身を言う。
- 群を開け閉めすると、別の物を選んでも再読み込みしても同じ形で開く。
- 衝突中の変数から 1 押しで要件パネルへ。検査の無いファイルでは、検査の在り処とファイルの保存が出る。

## 正直な限界

- **検査を足すフォームはアプリに無い。** D4 は在り処を正直に言うだけで、足す手段は作っていない。
  作るか (どこに、何の述語から) は当事者の判断待ち。
- 既定で閉じた群の中を、他の場所の文 (「Properties で質量を宣言して」等) が名指すことがある。
  閉じた見出しが中身を列挙するので辿れるが、1 押し増える。
- 何も選んでいなくても、最後に選んだ物 (アクティブな物) の本体が残る — 以前からの振る舞いで、
  この ADR では変えていない。

## 検証

goal ごとの支えの正本は論証木 `docs/gsn/adr-192-properties-is-grouped-and-has-no-dead-ends.gsn` (事業木では p_reach の `ByRemovingDeadEndsBeforeTheVerdict` に吊る)。

- `src/view/PropertiesGroups.test.js` — 群の順と既定、読み書き (未知・壊れた値は既定)、未宣言で throw、
  物は 4 群・ほかは 2 群、`setNPanelData` が書く種がすべて表に在る。
- `src/context/DiscoverySummary.test.js` — 検査の種ごとに文言と行き先が揃い、検査が無いときの文が
  足せない入口を名指さない。
- `src/service/DownloadName.test.js` — 名前の畳み方と、`.download =` を書くのが 1 か所だけ。
- `e2e/properties-groups.spec.js` — 4 群の順・既定の開閉・閉じた見出しの中身・検査が宣言より上、
  開閉が次の選択と再読み込みを越えて残る、変数では本体の下に 2 群。
- `e2e/properties-dead-ends.spec.js` — 衝突中の変数から要件パネルがその変数のまま開く、検査が無い
  ファイルで在り処が出てボタンが `.json` を保存する。
