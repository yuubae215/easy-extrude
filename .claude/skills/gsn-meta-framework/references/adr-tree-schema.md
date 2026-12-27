# ADR 木の型 (schema-adr)

ADR に併設する `.gsn` の**骨格を固定する**。目的は当事者の投資判断のレビューで、読む人が
木ごとに読み方を覚え直さなくて済むこと。ゴールの粒度と分解の軸は書き手 (Claude) が選ばず、
既にレビューされている正本 (利益の式の項・ADR の段・ADR の決定・残し) に 1 対 1 で結ぶ。

top goal の `labels` に `schema-adr` を書いた木だけが、この型で検査される
(`gsn_tool.py lint`)。型より前の 79 本は `frozen` (凍結 — 読むだけの記録) を宣言している (ADR-187 D5)。
凍結した木を直すときは型へ移し、`frozen` を外して `FROZEN_BASELINE` を下げる。新しい木は必ず型で書く。

## 骨格

```
G0  ADR-n は〈利益の式の項〉を動かす: 〈何が変わるか〉          labels: schema-adr, term-*, change-*
    context  "現状: …"          (今の悪さの実測・観測)
 S  "確かめ方・一般性・折り合いで論じる"
  G1  pillar-probe     結論まで安く速く着く
   S  "段ごとに論じる"
    goal stage-<段>    〈段〉で〈何が分かるか〉が分かる
       └ solution / context "工数: 見積 … / 実績 …"  + 分かったことの証拠
    goal stage-trial   当事者が試して分かること (人に関わる項の木は必須 — 規則 14)
       └ 試すまで owner-trial + 満期 / 試したら solution "試用: …"
  G2  pillar-general   設計は一般的な形と準同型
   S  "決定ごとに論じる"                        (計算を含まない ADR)
    goal decision-Dn   決定 Dn が成り立たせる性質 (1 文 1 主張)
       ├ context        "一般形: …"           (崩れがあれば "崩れ: …" も)
       ├ justification  "却下: …"             (任意 — 正本は ADR 本文。ADR-187 D4)
       └ solution       証拠
   ─ または、計算を含む ADR (root に computational) では ─
   S  "論理と計算機に分けて論じる"
    G2L layer-logic     何を計算するか
     S "決定ごとに論じる" → decision-Dn (全決定。計算機の語を書かない)
    G2M layer-machine   どう計算するか
     S "決定ごとに論じる" → decision-Dn (計算機の面がある決定だけ。G2L の同じ Dn の詳細化)
  G3  pillar-tradeoff  折り合いが名指しされている
   S  "残しと崩れごとに論じる"
    goal  速さのために捨てた一般性と、後で戻す費用 — 状態はちょうど 1 つ:
          def-NNN         残し        登録簿に行があり (ticket = この ADR)、満期で戻す     開
          owner-decision  判断待ち    残しにするか受け入れるかを当事者が決めていない       開
          owner-trial     実利用待ち  当事者が使ってみないと決まらない (満期つき)          開
          accepted-break  受け入れた崩れ  戻さない。反証の形を書いた assumption を持つ    閉
          (崩れから来た goal は from-Dn も持つ)
```

**木が閉じる = 残しも判断待ちも実利用待ちも 0 個。** 決着した残しは木から消える (経緯は git と ADR 本文が持つ)。
状態機械は `docs/STATE_TRANSITIONS.md` §ADR の木の折り合い、決定の正本は ADR-177。

## 規則 (lint が落とすもの)

1. **G0** は `term-*` をちょうど 1 つ持ち、ADR (`docs/adr/ADR-*.md`) を artifacts に持つ。
2. **戦略の文言は 5 つだけ**: 「確かめ方・一般性・折り合いで論じる」「段ごとに論じる」
   「決定ごとに論じる」「論理と計算機に分けて論じる」「残しと崩れごとに論じる」。
   新しい分解の軸を作らない — 軸が要ると感じたら ADR の切り方を疑う。
3. G0 の下は `pillar-probe` / `pillar-general` / `pillar-tradeoff` の 3 goal ちょうど。
4. **段**: `stage-*` の goal が 1 つ以上。各段に `工数:` で始まる solution か context が要り、
   **見積の値を持つ** (`見積 記録なし` は通さない)。見積は起票時に、実績は実装後に (コミットの日付・件数・
   差分行数で足りる) 書く。型より前に起票された木を移すときだけ、G0 に `estimate-predates-schema` を付ける。
5. **決定**: `decision-Dn` の集合 = ADR の Decision 節の `Dn` の集合 (平置き、または論理層)。
   計算機層の `decision-Dn` は論理層に同じ Dn があること。番号の無い決定は ADR 側に番号を振る。
6. 決定は `一般形:` の context を持つ。`却下:` の justification は任意 — 却下した案と理由の正本は
   ADR 本文 (ADR-187 D4)。木にしか無いのは一般形と崩れなので、そちらを必ず書く。
7. **崩れ**: 一般形と対応しない決定には `not-homomorphic` を付け、`一般形:` の context に
   `崩れ:` を書き、G3 に同じ Dn の `from-Dn` を持つ goal を置く。`from-Dn` は `not-homomorphic` の
   決定だけを指す。近似・許容誤差・打ち切り・離散化は計算機層の崩れの典型。
8. **残しは登録簿と双方向に対応する**: G3 の `def-NNN` の集合 = `docs/DEFERRAL_LEDGER.md` の行のうち
   ticket がこの ADR のもの。登録簿から行を消した (決着した) ら、同じ commit で goal を消すか、崩れが残るなら
   `accepted-break` に移す。ADR 本文の「残し」節は起票時の記録で、照合には使わない (本文は動かないので、
   それを源にすると木が閉じない — ADR-177 D3)。
9. **折り合いの状態はちょうど 1 つ**: `def-NNN` / `owner-decision` / `owner-trial` / `accepted-break`。`accepted-break` は
    `from-Dn` と、何が反証すれば開け直すかを書いた `assumption` を持つ。折り合いの `owner-trial` は `from-Dn` を持つ。
10. goal の summary は 100 字以内の 1 文 1 主張。
11. **最上位の state は書かずに導く** (ADR-187 D1)。ADR の Status と未決の枝 (`def-NNN` / `owner-decision` /
   `owner-trial` / `support-*` の goal) の個数から: Proposed/Draft → `UnderReview`、Accepted で未決 0 →
   `Approved`・未決あり → `ToBeDeveloped`、Superseded/Deprecated → `ToBeReviewed`、Rejected → `Disapproved`。
   `pnpm test:gsn-debt` G8 が照合し、`node scripts/check-gsn-debt.mjs --fix-state` が書く。Status の写しの
   ラベル (`proposed` / `accepted` / `implemented` など) を top goal に置かない (lint のエラー)。
   この規則は凍結した木にも当たる。
12. **段・決定・折り合いの goal は最後の goal の段** (ADR-187 D5)。その下に goal / strategy を置かない —
   形の警告を出さない代わりに、深さが型の外で伸びないことを lint が問う。
13. **証拠は CI が走らせるテストを指す** (ADR-187 D2)。テストのファイルを指す solution は、そのファイルが
   CI の範囲 (`scripts/gsn-tree.mjs` `CI_SCOPES`) に入っていること (G9)。刻印 `(commit <hash>, <date>)` は
   CI で走らない証拠 (手の実測・実機) にだけ書く。経緯・起票時の記述・議事録は書かない
   (経緯は git と ADR が持つ。状態が変わったら summary を書き換え、state を動かす)。
14. **人に関わる項の木は、当事者が試す段を持つ** (ADR-212 D1)。項が `term-p-reach` / `term-p-operate` で ADR が 212 以降の
   木は、G1 に `stage-trial` の goal を 1 つ以上置く。試すまでは `owner-trial` を付け、子の assumption に
   何を試すかと `満期=DATE:YYYY-MM-DD` を書く (solution は要らない)。試したら `owner-trial` を外し、次の形の solution を書く:
   `試用: 端末: … / 感想: … / 直した点: … / 迷った箇所: … (PR #n, YYYY-MM-DD)`。4 項目とも必須で、無ければ「なし」と書く。
   211 までの木は書き換えない (当事者の選択 2026-12-26)。
15. **e2e は人が使えた証拠に数えない** (ADR-212 D2)。規則 14 の木では、`e2e/` を指す solution を G1 の段に置かず、
   それが確かめる `decision-Dn` の下に置く — e2e が示すのは「決めたとおりに作れた」こと。

## 書き分け

- **論理層**: 数学・仕様として何が成り立つか。浮動小数点・刻み・データ構造・並列・計算量の
  語が出たら計算機層の主張。
- **計算機層**: 論理をどう計算したか。アルゴリズム・誤差・計算量・対象での時間。
  論理を保つ (準同型) なら `一般形:` に対応だけ書き、保たないなら崩れとして名指しする。
- **context** は前提となる事実と範囲だけ。当事者の発言は ADR 本文に置く。
- **assumption** は反証されうる仮説と、反証の形。
- **`owner-decision`** ラベル: 当事者の判断を待っている goal。`gsn_tool.py review` が冒頭に集める。
  **俯瞰 (`/whiteboard` の「決めてほしいこと」) や PR のレビューで当事者が答えた折り合いには使わない** —
  答えが受け入れなら最初から `accepted-break`、戻すなら `def-NNN` で書く。「使ってみないと分からない」は
  判断待ちにせず `owner-trial` (満期つき) で書く — `accepted-break` には満期が無く一覧にも出ないので、確かめる
  はずの項目が知らされずに閉じる。答えた場所 (俯瞰・PR のコメント・当事者の日付) を summary に書けないものは
  `owner-decision` に残す。`owner-decision` は、当事者がまだ答えていない判断だけに使う (一覧に決定済みの
  項目が混ざると、一覧が読まれなくなる — ADR-187 D3)。
  子の assumption か context に `満期=DATE:YYYY-MM-DD` (もう一度知らせる日) を書く (無ければ lint のエラー — ADR-187 D3)。
- **`owner-trial`** ラベル: 当事者の実利用を待っている goal (ADR-187 D3)。子の assumption か context に
  何を試すかと `満期=DATE:YYYY-MM-DD` を書く (無ければ lint のエラー)。個数は G10 の ratchet。満期を過ぎても
  gate は落とさず、`review --open` の先頭 (⚠ 満期切れ) と `check-gsn-debt` の印字で知らせる (日付で落とすと同じ commit が
  翌日赤になる) — 当事者に結果を聞いて solution を書き `owner-trial` を外すか、理由を書いて延ばす。
  repo に跡が残る待ちなら DATE ではなく PATH / GREP の満期を使う。
  満期は**試す機会ごとに**そろえる (ADR-212 D1): 同じ画面を続けて触れば済む待ちは同じ日、別の機会の待ちは別の日。前の木の
  日付を写さない — 1 日に全部の知らせが来ると、どれも読まれない。待ちの日付は `gsn_tool.py review --open` で見る。
  置き場所は問いで決まる: 「見つかるか・使えるか」は G1 の `stage-trial`、「捨てた一般性が困らないか」は G3 の折り合い (`from-Dn`)。
- **試用の記録の書き手は Claude** (ADR-212 D3)。当事者は PR にふだんどおりコメントするだけでよい。Claude がマージ前に
  同じ PR で木へ書き写し、マージの後に来たコメントは次の PR で書き写す。「感想」は当事者の言葉のまま引く。
  迷った箇所がコメントから読めなければ、Claude が 1 問だけ聞く (推測で「なし」と書かない)。
- **形の警告** (深さ・fan-out・strategy の無い goal→goal・根が複数) は型の木と凍結した木では出さない
  (ADR-187 D5 — 骨格が型で決まるか、読むだけの記録なので、誰も直さない警告が新しい警告を埋める)。
- **固定の戦略の fan-out** は正本 (段・決定・開いている残し) が決めるので、推奨の 2〜7 で警告しない。
- **移行の数**: 型も凍結も名乗らない ADR の木は 0 本、凍結の本数は `pnpm test:gsn-debt` G7 が ratchet で
  数える。凍結した木を移したら同じ commit で `FROZEN_BASELINE` を下げる (ADR-187 D5)。

## レビューの読み方

`python3 .claude/skills/gsn-meta-framework/scripts/gsn_tool.py review docs/gsn/<木>.gsn`
は、どの木も同じ順 (判断待ち → 項と開閉 → 確かめ方と工数 → 決定と一般形・崩れ → 折り合い: 残し / 判断待ち /
受け入れた崩れ) の
Markdown を出す。当事者が読むのはこれで、`.gsn` は機械と差分のための正本。

当事者を待っている枝を木をまたいで 1 つの一覧にするのは
`python3 .claude/skills/gsn-meta-framework/scripts/gsn_tool.py review --open docs/gsn/*.gsn`
(判断待ち → 実利用待ち、それぞれ満期の近い順)。PR のひな形の「論証木」節にこの冒頭を貼る (ADR-187 D3)。
同じ一覧を毎朝の `gsn-owner-digest` workflow が固定の Issue (ラベル `gsn-owner-digest`) に書き写す — 本文は毎朝
書き換え、コメントは新しい判断待ちか満期切れが出た朝だけ。

手本: `docs/gsn/adr-172-a-response-says-each-fact-in-one-vocabulary.gsn` (平置き)、
`docs/gsn/adr-157-interference-is-asked-per-motion-phase.gsn` (論理と計算機)、
`docs/gsn/adr-177-an-adr-tree-has-one-skeleton-and-closes-with-the-ledger.gsn` (見積を持つ新しい木・受け入れた崩れ)。
