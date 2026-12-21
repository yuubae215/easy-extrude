# 186. IFC クラスは生産ラインのものを先に出し、名前の語から 1 つを決定的に勧める

- Status: Accepted (2026-12-16 — 当事者が案 1+2+3 を選び、「柵とセンサーと制御盤はよく使う」)
- Date: 2026-12-16
- Deciders: yuubae215 (要件 — よく使う IFC クラスを使わせやすく。モデル化は自動化設備の周りだけで、隣の工程は文脈として残す。柵・センサー・制御盤が日常の 3 つ), Claude (起票)
- 状態台帳: `docs/STATE_LEDGER.md` に「最近使った IFC クラス」の行 (0..6、表示状態のみ) を足した (コードと同じ commit)。D5 の改訂 (2026-12-21) で「端末に残る」に書き換えた
- Retires: なし
- Supersedes / Superseded by: ADR-025 の「建築・構造でよく出会うクラス」という選び方を、このアプリの用途 (生産ライン) へ置き換える (分類の仕組み — `Solid.ifcClass`・コマンド・ティント — は変えない)

## Context — Goal と力学

### Goal (性質)

> **柵・センサー・制御盤のような、ラインで日常的に付けるクラスが 1 タップで付き、ピッカーを開けば
> ラインの機器が最初に見える。建築の部材は必要なときだけ開く。**

### 力学

1. **一覧は建築向けだった。** ADR-025 の 22 クラスは柱・梁・壁・階段が中心で、ラインの機器 (柵、センサー、
   制御盤、PLC、コンベア) を表すクラスが無かった。スマホで当事者が見て「そんなに使わない」と言った。
2. **IFC 4.3 で実在を確かめた** (buildingSMART/IFC4.3.x-development の schema 文書、2026-12-16):
   `IfcRailing` (FENCE / GUARDRAIL)、`IfcSensor`、`IfcActuator`、`IfcController` (PROGRAMMABLE = PLC)、
   `IfcElectricDistributionBoard` (MOTORCONTROLCENTRE / SWITCHBOARD)、`IfcTransportElement`
   (CONVEYOR の値は無い — USERDEFINED)。**`IfcEquipmentElement` は IFC 4 に無い** (IFC2x3 のもの)。
3. **「置いたときに分類する」入口は無かった。** パラメトリック資産のコミットは数値を文書へ書くだけで、
   シーンに箱を置かない (ADR-063 — "numbers, not boxes")。物の出自から分類を決める経路が存在しない。
   在るのは**名前**だけで、人はラインの物に「安全柵」「制御盤」と名前を付ける。
4. **勧めは決定であって推定ではない** (動詞境界 ADR-056/077)。名前の語が表に在れば 1 つに決まり、
   無ければ何も言わない。類似度やコーパスは使わない。

## Decision

- **D1 — 群を用途の順に並べ、建築を畳む。** `IFC_GROUPS` (`src/domain/IFCClassRegistry.js`) が群の順と
  `folded` を宣言する: Line equipment → Zones & context → Generic → (畳む) Structural / Architectural /
  Site & building / Legacy (IFC2x3)。宣言の無い群を名乗るクラスは読み込み時に throw (原則 #31)。
  検索は畳んだ群の中まで届く。
- **D2 — ラインのクラスを足す。** Fence / Guard (`IfcRailing`)、Sensor、Control Panel
  (`IfcElectricDistributionBoard`)、Controller (PLC)、Actuator、Transport、Assembly、Table / Shelf
  (`IfcFurniture`)。`IfcEquipmentElement` は消さずに Legacy へ — 保存済みのシーンのバッジを保つ。
- **D3 — 名前の語からクラスを 1 つ勧める。** `IFC_NAME_WORDS` (`src/domain/IFCNameWords.js` — 入力の語彙
  なので UI 言語の census には理由つきで宣言) の最初に当たった行。ラテン文字の語は**単語として**だけ当たり (`cell` は parcel に当たらない)、
  日本語の語は区切りが無いので部分一致。**自動では付けない**: 勧めは下のチップの先頭に
  「From name: …」と**見える言葉**で出し (タッチに hover は無い — 原則 #13)、人が押したときだけ付く。
  (改訂 2026-12-17 — PR #501 レビュー 2・3: 初版は末尾の「?」と hover の説明、語は部分一致だった)
- **D4 — 1 タップのチップ。** IFC 欄の下に最大 4 つ: 名前の勧め → 最近使ったもの → 日常の 3 つ
  (`IFC_EVERYDAY` = 柵・センサー・制御盤)。今付いているクラスは出さない。並べ方は純粋関数
  `ifcQuickPicks()` ただ 1 つ。
- **D5 — 最近使ったものは表示状態で、この端末に残る。** `uiStore.ifcRecent` (最大 6、新しい順)。シーンにも契約にも
  載せない (原則 #29)。端末の `localStorage` (`ee_ifc_recent`) に、どのシーンでも同じ 1 つの並びとして残し、
  再読み込みしても消えない。読みは寛容 (壊れた値・今は無いクラス名・重複・上限を超えた分は捨てる —
  `parseIfcRecent`)、書くのは `noteIfcClassUsed` ただ 1 つ。保存できない環境ではこのタブの間だけ覚える。
  形は ADR-188 の説明済みの語と同じ。
  (改訂 2026-12-21 — 当事者「最近使ったクラス残るのすごい良いと思ってたのに」。初版は再読み込みで日常の 3 つへ
  戻した。端末ごとに残すこと・シーンをまたいで 1 つにすることは当事者が推奨どおりと答えた — DEF-096 を閉じる)

## Consequences

- ピッカーを開くと柵・センサー・制御盤が先頭に見え、柱や階段は「▸ Structural」の中。
- 名前が「安全柵 北」なら、チップの先頭が「From name: Fence / Guard」になる。名前に語が無ければ日常の 3 つ。
- 語の追加は `IFC_NAME_WORDS` に行を足すだけ (長い・特定的な語を先に)。

## 正直な限界

- PredefinedType (FENCE / MOTORCONTROLCENTRE など) は持たない — 分類はクラス名だけ (ADR-025 のまま)。
- 「最近使った」は端末・ブラウザごとで、別の端末では日常の 3 つから始まる (D5 改訂 2026-12-21)。
  2 つのタブを同時に開いていると後に書いた側が残り、もう片方は再読み込みまで前の並びのまま。
- 日本語の語は部分一致なので、語を含む別の語にも当たる (「棚卸し」は Table / Shelf を勧める)。勧めは
  押すまで付かないので、誤りの費用はチップ 1 つ分に留まる。

## 検証

goal ごとの支えの正本は論証木 `docs/gsn/adr-186-ifc-classes-for-the-line-come-first.gsn` (事業木では p_operate の `OtherAdoptionBranchesCovered` に吊る)。

- `src/domain/IFCClassRegistry.test.js` — 群の宣言と個数 (空の群が 0)、ラインが先頭で建築が畳まれる、
  名前の語の決定、チップの並びと上限、最近使ったものの更新。
- `e2e/npanel-picker.spec.js` — スマホでチップが日常の 3 つ、名前を「制御盤 A」にすると先頭が
  「From name: Control Panel」、押すと付いてチップから消える。ピッカーはラインから開き、Structural は畳まれ、
  検索は畳んだ群の中まで届く。
