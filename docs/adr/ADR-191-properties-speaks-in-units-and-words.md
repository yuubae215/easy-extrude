# 191. Properties は単位と言葉で話す — 数字は単位つき、区間と譲れる度合いは言葉で

- Status: Accepted (2026-12-20 — 当事者が「数字と言い回し」から始め、単位は「見出しに単位、末尾の 0 を落とす」、区間は「言葉と mm、must → firm / should → flexible」を選んだ)
- Date: 2026-12-20
- Deciders: yuubae215 (要件 — Issue #496 の 2 つ目の塊「数字」。単位の出し方と区間・譲れる度合いの言い方を 3 つの案から選んだ), Claude (起票)
- 状態台帳: 変更なし (表示の言い方だけ。保存される値・状態は変えない)
- Retires: なし
- Supersedes / Superseded by: なし

## Context — Goal と力学

### Goal (性質)

> **Properties に出る数字と範囲を、記法を知らない人がそのまま読める。単位が分かり、範囲と
> 「どれだけ譲れるか」と「どれだけ離れているか」が言葉で書かれている。**

### 力学

1. **単位が無い。** 位置・大きさは `250.000` と小数 3 桁で出て、内部は mm (ADR-136) なのに画面から
   m か mm か分からない。整数か丸めた値かも分からない。
2. **大きさの箱が灰色で黙る。** 位置は入力できるが大きさはできず、理由も変え方も書かれていない。
3. **数学の記法がそのまま出る。** 変数を選ぶと要求が `[300, 600)`、譲れる度合いがファイルの値のまま
   `(must)` / `(should)`、衝突が `No overlap — gap [600, 800)`。同じ `fmtGap` が 5 つのコンポーネントに
   写されていた (§1.1)。
4. **パネルは幅 200px。** 数字の 1 つずつに単位を付けると入力欄で数字と単位が場所を取り合う。

## Decision

- **D1 — 数字は 3 桁まで・末尾の 0 を落とし、単位は見出しに 1 度。** `src/view/PanelNumbers.js` の
  `panelNumber()` が `250` / `12.5` / `1.235` と書き、`-0` を出さない。位置・大きさの見出しは
  `Location (World, mm)` / `Size (W × D × H, mm)`、回転は `°`。見出しは大文字で描かれるので、単位は
  大文字にしない (`MM` はメガメートルに読める)。大きさの箱の下に変え方を一言添える — 端末の入力の
  言葉で (原則 #13): マウスなら「To change the size: Edit mode (Tab), pick a face, then Extrude (E).」、
  タッチなら「To change the size: tap Edit, then Face, then drag a face.」(タッチでは面を叩くと押し出しが
  始まる)。出し分けは `hasFinePointer()` で、文は `PanelNumbers.js` の `SIZE_CHANGE_NOTE` 1 表。
- **D2 — 区間と隙間は言葉にする、正本は 1 つ。** `src/view/RangeWords.js` が、半開区間 `[600, 1200)` を
  `600–1200 mm (1200 excluded)`、片側が開いていれば `600 mm or more` / `under 50 kg`、衝突の隙間
  `[hi, lo]` を `200 mm apart (600–800 mm)` (ちょうど 0 なら `touch at 600 mm but do not overlap`) と書く。
  負や有限でない隙間は「重ならない」と言わずに throw する (重なりか壊れた値 — 原則 #11)。
  単位は変数が宣言したもの。領域 (region) の軸は世界の軸なので、宣言が無ければ mm。
  5 つの `fmtGap` の写しを消してここから読む。`src/components/**` に半開区間の括弧の template を
  書くと `RangeWords.test.js` が落とす (書く瞬間に問う場所 — #19 Q3)。
- **D3 — 譲れる度合いは firm / flexible。** 対訳表に `TERM.FIRM` (`firm` — 譲れない) と
  `TERM.FLEXIBLE` (`flexible` — 衝突を収めるために動かせる) を足し、`negotiabilityWord()` がスキーマの
  `must` / `should` をこの語へ写す (スキーマの全ての値に行があり、未宣言の値で throw — 原則 #31)。
  ファイルに書く値は `must` / `should` のまま。要件の入力欄の選択肢も、表示は firm / flexible、
  値は must / should。括弧つきの `(must)` / `(should)` は退役語で、census が数える。

## Consequences

- Cube を選ぶと `LOCATION (WORLD, mm)` の下に `0 / 0 / 50`、大きさの下に変え方が出る。
- 衝突中の変数を選ぶと `vision_engineer 200–350 mm (350 excluded) · flexible`、
  `No overlap: 30 mm apart (350–380 mm)` と出る。交渉パネル・作者モード・Why の説明の隙間も同じ言葉。
- その他の修正: Flow node の `Declare as a node` ボタンがパネル幅で切れていたのを、折り返すようにした。

## 正直な限界

- ファイルを書く人は `must` / `should`、画面は `firm` / `flexible` — 同じ値に 2 つの語がある (D3 の崩れ)。
  ファイルを手で書く人が画面の語をファイルに書いてしまえば、検証が `negotiability "firm" is not valid` で
  止める。この誤りが実際に起きたら、ファイルにも別名を許すか、画面に両方を出すかを開き直す。
- 交渉デモの事実欄 (`ContextInspector` の `interval [a, b] unit`) は閉区間の表記で、この段では変えていない。
- パネルの並び順・折りたたみ・行き止まり (Issue #496 の残りの塊) は変えていない。

## 検証

goal ごとの支えの正本は論証木 `docs/gsn/adr-191-properties-speaks-in-units-and-words.gsn` (事業木では p_reach の `ByRemovingDeadEndsBeforeTheVerdict` に吊る)。

- `src/view/PanelNumbers.test.js` — 3 桁まで・末尾の 0 を落とす・`-0` を出さない。タッチの文にキーの名前が無い。
- `src/view/RangeWords.test.js` — 区間・片側が開いた区間・領域・隙間・接する場合の言葉、負や有限でない隙間で throw、スキーマの全ての
  negotiability に語があり未宣言で throw、`src/components/**` に半開区間の template が無い。
- `src/GlossaryCensus.test.js` — `(must)` / `(should)` が画面の文字列に無い。
- `e2e/properties-numbers.spec.js` — Cube の位置が `50`、見出しの単位が大文字にならず、大きさの変え方が
  出る。衝突中の変数で範囲・firm / flexible・隙間が言葉で出て、`(must)` / `[200, 350)` / `gap [` が無い。
