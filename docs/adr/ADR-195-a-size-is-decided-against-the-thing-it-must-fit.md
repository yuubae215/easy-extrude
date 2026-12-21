# 195. 大きさを持つ値は、比べる 3D の物と並べて決める — グリッパーの開き幅をワークと見比べる

- Status: Accepted (2026-12-21 — 当事者が #518 の俯瞰で 4 つを選んだ: 最初は開き幅だけ / スライダー + 3D の下書き / 比べる相手はファイルに書く / 挟む向きもファイルに書く)
- Date: 2026-12-21
- Deciders: yuubae215 (要件 — #514 をスマホで試した 2026-12-20 の指摘「数値入力だけのものはしんどい。グリッパーの開き幅ならワークの大きさに対して見て決められたら簡単」、#518 の俯瞰での選択), Claude (起票)
- 状態台帳: `docs/STATE_LEDGER.md` に「大きさの下書き」と「開き幅の顎」の行を足した
- Retires: なし
- Supersedes / Superseded by: なし

## Context — Goal と力学

### Goal (性質)

> **大きさを持つ値の質問に、数値を打たずに、比べる 3D の物と並べて見ながら答えられる。スマホでも指で。**

最初の 1 つは Robot Cell — Robotics Checks のグリッパーの開き幅 (`oq_unknown_f_gripper_stroke`)。答えるまで
`a_gripper_env` は判定できない (blocked)。

### 力学

1. **質問の答えは数値の箱だけだった。** 単位の箱も手で打つ。開き幅をワーク (80 × 40 × 60 mm) と見比べる手段が
   画面に無く、「40 mm のワークを掴むには何 mm 開けばいいか」を頭の中で比べるしかなかった。
2. **ファイルにはグリッパーとワークのつながりが無い。** 何と比べるかを、アプリは名前や距離から推し量るしかない。
   推し量りは外れることがあり、外れた理由が画面に出ない (当事者は「ファイルに書く」を選んだ)。
3. **平行グリッパーはワークのどの辺でも挟める。** 40 mm の辺か 80 mm の辺かは使う人しか知らない (当事者は
   「向きもファイルに書く」を選んだ)。
4. **スマホで 3D の中の物を指でつまむと、視点を回す操作と取り合う** (原則 #14)。要件パネルも下を取っている。

## Decision

- **D1 — 比べる相手と向きは、ファイルの事実に書く。** `given[].against.<属性>` = `{ref, axis}`。`ref` は
  `specification.layout` の大きさを持つ物、`axis` はその物の `dimensions` の鍵 (`x` / `y` / `z`)。Robotics の見本は
  `f_gripper.against.stroke = {ref: "workpiece", axis: "y"}` (40 mm の辺)。書いていない質問は今までどおり数値の箱
  だけで、何も推し量らない。参照が無い・向きが不正・属性が無い・大きさの無い物は検証のエラー
  (`ValueAgainst.againstErrors`)。形はスキーマ、意味は検証 (ADR-170 S3 の先例どおり context/0.7 のまま加算)。
- **D2 — 質問のカードにスライダーを置き、動かすと 3D のワークの両脇に顎が 2 枚出る。** 顎の内側の間が今の値。
  スライダーは 0 から物の 2 倍 (または +50 mm) まで。カードは「Workpiece is 40 mm across (y)」と、今の値との差
  (「12 mm wider than the workpiece」/「8 mm narrower: it cannot open around the workpiece」) を言う。
  動かしている間は**下書き** (`context.quantityDraft`) で、ファイルには何も書かない。Answer で、数値の箱と同じ
  `{value, unit: "mm"}` を同じ `answerQuestion` で書く (undo できる 1 つの変更)。数値の箱は「or type it」として隣に
  残す。顎が初めて出たとき、カメラをワークへ一度だけ寄せる (動かすたびには寄せない)。
- **D3 — 顎の大きさはファイル、置き場所は今の 3D。** 比べる大きさは check が判定に使うのと同じファイルの値。
  ワークの中心と向きは今の 3D の物から読むので、ワークを動かしても顎はワークの脇に出る。差の言葉は
  クライアントで導いた絵で、何も判定しない (原則 #29) — `a_gripper_env` の判定は今までどおり答えた値から。

## Consequences

- Robotics の Questions で、グリッパーの質問にスライダーが出る。動かすと 3D のワークの両脇に青い顎が出る
  (ワークより狭いと黄色)。Answer を押すと質問が消え、顎も消え、`a_gripper_env` が blocked から判定に変わる。
- 要件パネルを閉じる・質問に答える・別のファイルを読むと、下書きと顎は消える。
- **比べる物が 3D に無いとき (消した — ADR-189 で空にできる)、カードはスライダーを出さない。** 理由を 1 行書き
  (「Workpiece is not in the 3D view … type the value below」)、「or type it」の数値の箱だけを残す。有無はカードを
  描くときに問う (`OpeningMath.againstInView` — Outliner の項目に `against.objectId` が在るか)。PR #520 のレビューで、
  スライダーの刻みごとに警告のトーストが積み上がり、スライダーは使えないまま残ると指摘されたのを直した。
  コントローラ側の守りも残すが、言うのは質問ごとに 1 回。

## 正直な限界

- **3D の中で顎を直接つまんでは動かせない。** スライダーだけ (当事者の選択。スマホで視点の操作と取り合うため)。
  論証木の `TheJawsAreMovedByASlider` (受け入れた崩れ) に開き直す条件を書いた。
- **#518 の残り — 大きさを持たない値 (クライテリアの重み・閾値) を感覚で仮に決める — はまだ。** 仮の値を
  ファイルにどう書くか、仮の値で判定するかは、次の段で俯瞰から決める。
- `against` は今は開き幅の 1 か所だけ。距離・取付域のような値への広げ方は、使う質問が出てから。
- スマホでは 3D の真ん中が要件パネルの上端に近く、寄せた後のワークは画面の下寄りに見える。
- ワークの大きさを 3D で変えても、比べる大きさはファイルの値のまま (D3)。

## 検証

goal ごとの支えの正本は論証木 `docs/gsn/adr-195-a-size-is-decided-against-the-thing-it-must-fit.gsn` (事業木では p_reach の
`ThePanelForTheSelectionCanBeFound` の隣、`AnUnknownSizeIsDecidedByLooking` に吊る)。

- `src/context/ValueAgainst.test.js` — Robotics の宣言、質問が `against` を持つこと (宣言・文書が無ければ持たない)、
  4 種の誤りが検証のエラーになること。
- `src/view/OpeningMath.test.js` — スライダーの範囲、顎の位置 (内側の間 = 値)、広い / ちょうど / 狭いの言葉。
- `src/schema/ContextSchema.test.js` — `against.axis` の列挙が `AGAINST_AXES` と同じ。
- `e2e/opening-against.spec.js` — スライダーで顎が出て値が変わり、下書きは判定を変えず、Answer で質問と顎が消え
  blocked が消える。要件パネルを閉じると下書きと顎が消える。ワークを消すとスライダーが消えて理由を言い、顎と
  下書きも消え、トーストは出ない。
- `e2e/opening-against-phone.spec.js` — スマホで指の太さのスライダーに届き、タップで値が決まり、顎が出る。
