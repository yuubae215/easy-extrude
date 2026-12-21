# 187. ADR の木は state と証拠を、走っているものから読む

- Status: Accepted (2026-12-17 — 当事者が Issue #485 / #486 / #487 の対応を依頼し、移っていない木は「凍結を宣言」、形の警告は「ADR の木では出さない」を選んだ。実装は同じ PR。採択は当事者のマージをもって確定する — PR #502 で当事者が決めた運用)
- Date: 2026-12-17
- Deciders: yuubae215 (Issue #485・#486・#487 の起案、凍結と警告の扱いの選択), Claude (起票・実装)
- 状態台帳: 行を追加 — `docs/STATE_LEDGER.md` の「ADR の木の最上位の state」(5 状態。状態機械は `docs/STATE_TRANSITIONS.md` §ADR の木の最上位の state) 、「当事者の実利用待ち」(`owner-trial`)、「ADR の木の型」(型 / 凍結)
- 段: a (検査・木の書き換え・文書 — この commit)
- Retires: GREP:scripts/check-gsn-debt.mjs::UNMIGRATED_BASELINE · GREP:docs/DEFERRAL_LEDGER.md::\| DEF-083 \| · GREP:.claude/skills/gsn-meta-framework/scripts/gsn_tool.py::needs\sa\sjustification
- Supersedes / Superseded by: ADR-177 の D6 (「触ったときに移す」) と規則 6 の `却下:` 必須を置き換える。型そのもの (ADR-177 D1〜D5) は変えない

## Context — Goal と力学

### Goal (性質)

> **ADR の木を開いた人が、「この主張はいま成り立っているか」と「当事者を何が待っているか」を、
> 木を書いた日の記憶ではなく、いま走っているもの (ADR の Status・CI のテスト・登録簿) から読める。**

### 力学 (2026-12-17 の実測)

1. **最上位の `state` は手で書く欄で、書き換える機会が来ない。** Accepted の ADR 80 本のうち木も
   `Approved` なのは 21 本、54 本が `UnderReview` のまま。書き換えるのは `/gsn-maintain` の手順 4 だけで、
   その跡は履歴に無い。ADR-181 は Accepted のあとも木に `proposed` のラベルが残っていた —
   Status の写しをラベルに置くと、写しが先に古びる (23 本に `proposed` / `accepted` / `implemented` があった)。
2. **証拠の鮮度を刻印に頼っていた。** `/gsn-maintain` の鮮度判定は solution の `(commit <hash>, <date>)` を
   読むが、刻印は 538 件中 11 件にしか無い。一方で solution が指すテストの 620 件は、すべて CI が毎回
   走らせている — 落ちれば PR が通らない。鮮度はすでに CI が持っていて、刻印は第二の源だった。
3. **当事者を待つ枝が当事者に届かない。** `gsn_tool.py review` は判断待ちを冒頭に出せるが、PR のひな形にも
   `/whiteboard` の報告にも載せる場所が無い。事業木で実利用を待つ 3 goal は「実利用待ちで ToBeReviewed」と
   散文に書かれただけで、満期も数える場所も無く、何か月も止まっていた。
4. **ADR と木に同じことを書いていた。** 型の規則 6 は決定ごとに `却下:` を必須にしていたが、却下した案と理由は
   ADR 本文 (Options considered・Decision) が正本である。木にしか無いのは `一般形:` と崩れ。
5. **移っていない木は移らない。** 「触ったときに移す」(ADR-177 D6) では触らない木にノードが無く、
   型に移ったのは 91 本中 12 本。lint の警告 87 件のうち 77 件はこの 79 本の「深さ 2」で、誰も直さず、
   新しい警告が埋もれる。

## Options considered

- **state を書く機会を増やす** (`/gsn-maintain` を定期実行する) — 機会を増やしても書くのは人で、
  機会が来なければ同じことが起きる。Status から導けるものを書かせること自体が第二の源。却下。
- **state を導いて照合する** (D1) — 採用。
- **全 solution に刻印を求める** — 538 件の手作業で、CI が既に持つ事実を写すだけ。却下。
- **証拠のテストが CI の範囲に入っていることを数える** (D2) — 採用。
- **79 本をいま全部移す** — 決定と段の対応を 1 本ずつ起こす数千行の書き換え。当事者が凍結を選んだ。
- **形の警告をエラーに上げる** — 凍結した木を直す作業になる。当事者が「ADR の木では出さない」を選んだ。

## Decision — Strategy

- **D1 — 最上位の state は ADR の Status と未決の枝の数から導き、書いた値と照合する。**
  未決の枝 = `def-NNN` / `owner-decision` / `owner-trial` / `support-exploring` / `support-unexplored` の
  どれかを持つ goal。導き方 (`scripts/gsn-tree.mjs` `TOP_STATE_BY_STATUS` — 宣言の無い Status は throw):

  | Status | 未決の枝 | state | 意味 |
  |---|---|---|---|
  | Proposed / Draft | — | `UnderReview` | 当事者が採択を審議している |
  | Accepted / Partially superseded | 0 | `Approved` | 採択され、閉じている |
  | Accepted / Partially superseded | 1 以上 | `ToBeDeveloped` | 採択されたが未決の枝が残る |
  | Superseded / Deprecated | — | `ToBeReviewed` | 主張は後継へ移った |
  | Rejected | — | `Disapproved` | 採択されなかった |

  `check-gsn-debt.mjs` G8 が照合し、`--fix-state` が導いた値を書く。最上位の goal に Status の写しの
  ラベル (`proposed` / `accepted` / `implemented` など) を置かない (`gsn_tool.py lint` がエラー)。
- **D2 — 証拠は CI が走らせるテストを指す。** solution がテストのファイルを指すなら、そのファイルは
  CI の範囲 (`scripts/gsn-tree.mjs` `CI_SCOPES` — `pnpm test`・e2e・core の pytest など 7 つ) に入っている
  ことを G9 が数える。表は package.json・playwright.config.js・ci.yml の実物と照合する (ずれたら落ちる)。
  CI が毎回走らせるので、ADR の木では刻印と `/gsn-maintain` の手順 2〜3 を外す。刻印は CI で走らない証拠
  (手の実測・実機) にだけ残す。
- **D3 — 当事者を待つ枝は、ラベル・満期・一覧・PR の節で当事者に届ける。**
  実利用待ちを `owner-trial` で宣言し、子の assumption か context に `満期=DATE:YYYY-MM-DD` を書く
  (満期の文法に DATE を足した — `scripts/expiry-trigger.mjs`。repo に跡が残らない待ちだけに使う)。
  lint は満期の無い `owner-trial` を落とし、G10 は個数を ratchet で縛る。**満期を過ぎても gate は落とさない**
  (PR #502 レビューで改訂): 日付で落とすと同じ commit が翌日赤になり、止まるのは待ちと無関係な PR を出した側で、
  知らせは当事者に届かない。gate を落とす満期は repo の事象で決まる 4 形だけ (原則 #32)。日付の満期は
  `evaluateDate` が別の種として読み、`check-gsn-debt` の印字と `review --open` の先頭 (⚠ 満期切れ) で知らせる —
  `hasExpiryTrigger` / `evaluateTriggers` は DATE を読まないので、登録簿 (`check-deferrals`) や G4 で日付が gate に
  入ることもない。
  `gsn_tool.py review --open docs/gsn/*.gsn` が判断待ちと実利用待ちを木をまたいで 1 つの一覧に出し、
  PR のひな形の「論証木」節にその冒頭を貼る。
  **判断待ち (`owner-decision`) にも満期を付ける** (lint が求める)。満期は「もう一度知らせる日」の意味。
  **毎朝の定期ジョブ** (`.github/workflows/gsn-owner-digest.yml`) が一覧を固定の Issue 1 つ (ラベル
  `gsn-owner-digest`) の本文に書き写す。Issue の書き込み権限 (`issues: write`) を持つのはこの workflow だけで、
  ci.yml / deploy.yml の権限は変えない。本文の書き換えは通知を出さず、コメントは新しい判断待ちか満期切れが
  出た朝だけ足す (`scripts/gsn-owner-digest.mjs`) — 通知が来るのは当事者が動く理由ができた日だけ
  (PR #502 当事者コメント)。GSN を触る PR が無い週も、一覧は当事者に届く。
  **判断待ちに置くのは、当事者がまだ答えていない判断だけ** (改訂 2026-12-21 — PR #522 レビュー): 俯瞰や PR の
  レビューで答えた折り合いは、答えた場所を summary に書いて、受け入れなら `accepted-break`、戻すなら `def-NNN`
  にする。「使ってみないと分からない」は `owner-trial` (満期つき) にする — `accepted-break` には満期も一覧も無いので、
  確かめるはずの項目が知らされずに閉じる。答えた場所を示せないものは `owner-decision` に残す。決定済みの項目が
  一覧に混ざると、一覧が読まれなくなる。書き手向けの詳細は `adr-tree-schema.md` の `owner-decision` の項。
- **D4 — `却下:` は任意にする。** 却下した案と理由の正本は ADR 本文。木の決定の goal が必ず持つのは
  `一般形:` (と崩れ) だけ。`review` は `却下:` があれば今までどおり出す。
- **D5 — 移っていない 79 本は凍結を宣言し、ADR の木では形の警告を出さない。**
  最上位の goal に `frozen` を付けた木は読むだけの記録で、型の検査 (規則 1〜10) と形の警告 (深さ・fan-out・
  strategy の無い goal→goal・根が複数) の対象外。エラー (uuid・artifact の実在・支えの宣言) は今までどおり。
  `schema-adr` の木も骨格が型で決まるので形の警告を出さない。その前提を lint が問う: 段・決定・折り合いの goal は
  最後の goal の段で、その下に goal や strategy を置くとエラー (深さが型の外で伸びない)。pillar を固定の戦略
  抜きで goal→goal に分けてもエラー (PR #502 レビュー — 「外した」のではなく「型が保証する」ことを selftest で問う)。G7 は「型も凍結も名乗らない木 = 0 本」と
  「凍結の本数は増えない」を問う。凍結した木を直すときは型へ移し、`frozen` を外して baseline を下げる。

```mermaid
flowchart LR
  ADR["ADR の Status<br/>(adr-status.mjs)"] --> D1["最上位の state<br/>(導出 — G8)"]
  Open["未決の枝の個数<br/>def / owner-* / support-*"] --> D1
  CI["CI の範囲<br/>(CI_SCOPES — ci.yml と照合)"] --> D2["証拠のテスト<br/>(G9)"]
  Trial["owner-trial + 満期=DATE"] --> Open
  Trial --> D3["review --open → PR の論証木の節<br/>満期切れは知らせるだけ (G10)"]
  Decision["owner-decision"] --> Open
  Decision --> D3
  D3 --> Issue["毎朝の固定 Issue<br/>(本文を書き換え・変化の日だけコメント)"]
```

## Consequences — Evidence と tradeoff

- 70 本の木の最上位の state を導いた値へ書き換えた (Accepted で閉じている木は `Approved`、残しや判断待ちの
  ある木は `ToBeDeveloped`)。23 本から Status の写しのラベルを外した。
- lint の警告は 87 件 → 0 件。消えた 1 件は凍結した木の context が退役したファイル (`SelectPulse.js`) を指していたもの。
- 判断待ち 5 件 (ADR-182〜186) に満期 2027-01-31 を付けた。
- 事業木の 3 goal (環境の再現・LINK NETWORK の読みやすさ・載っている物が壊れない) に `owner-trial` と
  満期 2027-01-31 を付けた。満期を過ぎると `review --open` の先頭と `check-gsn-debt` の印字が知らせる (gate は落とさない) —
  当事者に聞いて結果を書くか、理由を書いて延ばす。
- **崩れ (D3):** 義務は起きる事象の側に書くのが原則 #32 だが、当事者の実利用は repo に事象を残さないので
  日付で待つ。repo に跡を残す形 (たとえば `docs/dogfooding/` の記録) が出来たら、その待ちは PATH / GREP の満期へ移す。
- **崩れ (D5):** 凍結した木は「触ったら移す」を機械では強制しない (凍結した木への編集を検出しない)。
  凍結の本数が増えないことだけを数える。

## 残し

なし。凍結 (D5) が DEF-083 を決着させた。

## 検証 (証拠)

論証木 `docs/gsn/adr-187-an-adr-tree-reads-its-state-and-its-evidence-from-what-runs.gsn`。
問い所: `pnpm test:gsn` (lint と selftest 25 件 — 凍結・Status の写し・`owner-trial` の満期・`却下:` 任意)、
`pnpm test:gsn-debt` (`scripts/gsn-tree.test.mjs` と G7〜G10)。

## Lens notes

- 状態 (§1.4): 最上位の state は 5 状態で閾値を跨ぐので `docs/STATE_TRANSITIONS.md` に節を起こした。
  状態は保存せず導く — 書いた値は照合される写しで、正本は ADR の Status と木のラベル。
- 真実の源 (§1.1): Status のラベルの写し、刻印、`却下:` の写しの 3 つの第二の源を外した。
