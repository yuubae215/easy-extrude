# 190. Properties パネルは見つけられ、名前は 1 つ — 閉じても右端のタブが選んだものを名指す

- Status: Accepted (2026-12-20 — 当事者が「開き方と名前」から始め、名前は「Properties」、選んだときは「開かず、縁のつまみで示す」を選んだ)
- Date: 2026-12-20
- Deciders: yuubae215 (要件 — Issue #496「右パネル (N パネル) の開き方が分からず、中身の数字と並び順が読み取りにくい」の 1 つ目の塊「開き方と名前」。名前・選んだときの振る舞いを 3 つの案から選んだ), Claude (起票)
- 状態台帳: 変更なし (パネルの開閉 `nPanelVisible` は既存の 2 状態のまま。タブはその閉じた側の描き方で、状態を足さない)
- Retires: なし
- Supersedes / Superseded by: なし

## Context — Goal と力学

### Goal (性質)

> **選んだものの性質を見て直す場所 (Properties) が、N キーを知らなくても見つかり、画面のどこでも
> 同じ名前で呼ばれる。選んだものが、閉じたパネルの側で待っていることが見える。**

### 力学

1. **扉が N キーだけだった。** デスクトップではパネルは最初閉じていて、ヘッダーにボタンは無く、
   手がかりは画面下の `N Properties` 1 つ。物を選んでも閉じていれば何も変わらない (Issue #496)。
2. **1 つのパネルに 4 つの名前。** 見出し `Item`、画面下 `Properties`、tooltip `N-panel`、左パネルの文
   `the right panel`。名前の違う物は別の物に見える。
3. **自動で開くと 3D を覆う。** 選ぶたびに開けば気づくが、3D の右 200px を毎回覆い、ギズモが左へずれる。
   閉じたら次に選ぶまで閉じたまま、のような規則が別に要る。

## Decision

- **D1 — 名前は Properties、1 つ。** 対訳表 (`src/view/Glossary.js`) に `TERM.PROPERTIES_PANEL`
  (label `Properties`) を足し、`Item` (見出し)・`N-panel`・`the right panel` を退役語に入れる。
  画面に出る文字列を数える census (`src/GlossaryCensus.test.js`) が、古い言い方の再来を落とす。
  見出しには対訳の ⓘ (タップで説明) を付ける。
- **D2 — 閉じても、右端のタブが残り、選んだものを名指す。** デスクトップでパネルが閉じている間、
  右端に `◂ Properties` のタブを出し、何かを選んでいればその名前を 2 行目に添える (1 つなら名前、
  複数なら「2 objects」、変数は ref、把持の関係は「Grasp: 物の名前」— 語は対訳表 `TERM.GRASP_RELATION` から読み、パネルの節見出しと同じ)。押すか N で開く。
  選んでも自動では開かない (3D を覆わない)。名指しの規則は `src/view/PropertiesTab.js` の純粋関数で、
  選択の種ごとに 1 行、未宣言の種で throw する (原則 #31)。タブはパネル自身の閉じた姿として
  `NPanel.jsx` が描く — 右端の常設は 1 つのまま (ADR-106 D2)。狭い画面ではタブを出さない
  (ヘッダーの Properties ボタンがあり、幅が足りない — Issue #492)。
- **D3 — 開いたパネルに閉じるボタン。** 見出しの右に `▸` を置く。閉じる手段が N キーだけ、を無くす
  (原則 #14 — 終える手段を全入力に返す)。
- **D4 — 右上の角の積み順を 1 か所で宣言する。** ギズモ → 投影の切り替え (PERSP) → タブの順と高さを
  `RIGHT_CORNER_STACK` (`src/view/EdgeOccupancy.js`) に置き、3 つとも `rightCornerTop()` から `top` を読む。
  以前は PERSP がギズモの 46 + 128 を自分のコメントの中で写していた (§1.1)。最初の版のタブは
  PERSP の上に重なっていた — 写しが 3 つ目になる前に正本を 1 つにした。

## Consequences

- 起動直後から右端に `◂ Properties` が見え、Cube を選ぶと `Cube` が添えられる。押すと開き、見出しは
  `Properties`、`▸` で閉じるとタブに戻る。N は今までどおり開閉する。
- スマホでは変わらない (ヘッダーのボタンで開き、見出しが `Properties` になり、`▸` で閉じられる)。

## 正直な限界

- タブはパネルが閉じているときの手がかりで、パネルの中身 (単位の無い数字・長い 1 列・行き止まり) は
  変えていない。Issue #496 の残りの塊 (数字 / 区間と譲れる度合いの言い換え / 並び順・折りたたみ・
  行き止まり) は別の段で扱う (数字と言い換えは ADR-191、並び順・折りたたみ・行き止まりは ADR-192)。
- PC の幅では、タブは 3D の右端の上に重なる (幅 90〜180px、高さ 40px。スマホには出ない)。右端で物を掴む操作の邪魔になるかは、
  当事者が使ってみないと分からない。

## 検証

goal ごとの支えの正本は論証木 `docs/gsn/adr-190-the-properties-panel-can-be-found-and-has-one-name.gsn` (事業木では p_reach の `ByRemovingDeadEndsBeforeTheVerdict` に吊る)。

- `src/view/PropertiesTab.test.js` — 選択の種ごとの名指し、全ての種に行があり未宣言の種で throw、名前は対訳表の `Properties`。
- `src/GlossaryCensus.test.js` — `Item` / `N-panel` / `the right panel` が画面の文字列に残っていない。
- `src/view/EdgeOccupancy.test.js` — 右上の角の住人が重ならずに積まれ、未宣言の住人で throw。
- `e2e/properties-tab.spec.js` — タブが見え、選んだ物を名指し、PERSP の下にあり、押すと開いて見出しが
  `Properties`、`▸` で閉じてタブが戻り、N でも開閉する。何も選んでいなければ名指さない。
- `e2e/properties-tab-phone.spec.js` — スマホではタブを出さず、ヘッダーのボタンで開いて `▸` で閉じる。
