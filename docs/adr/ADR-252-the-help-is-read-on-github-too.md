# 252. ヘルプは GitHub でも読める。書くのは 1 か所

- Status: Accepted (2026-12-30 — 当事者「これ Github にも載せたいね」)
- Date: 2026-12-30
- Deciders: yuubae215 (GitHub に載せること), Claude (作り方・見せ方・検査・起票・実装)
- 状態台帳: 足す状態は無い
- Retires: none
- Supersedes / Superseded by: none (ADR-249・ADR-251 の内容を、もう 1 か所で見せる)

## Context — Goal と力学

### Goal (性質)

> **アプリを開く前の人も、GitHub で同じヘルプを読める。二つのヘルプが食い違わない。**

### 力学

1. ヘルプはアプリの中にしか無い。リポジトリを見た人は、何ができるかを操作から知れない。
2. 手で写すと、写した日から古くなる。
3. GitHub は白い画面でも黒い画面でも読まれる。

## Options considered

- **A (採用): アプリのヘルプからページを作り、リポジトリに置く。**
- **B: 手で書く。** 2 つの正本になる。却下。
- **C: README にアプリへのリンクだけを置く。** 読むのに開いて探す手間が要る。GitHub の検索にも掛からない。却下。

## Decision

- **D1 — `docs/HELP.md` と `docs/help/` は `pnpm gen:help` が作る。** 手順は `HelpTopics`、図はアプリの部品 `HelpFigure`、ボタンの絵は画面の絵から出す。手では直さない。
- **D2 — アプリのヘルプと違えば、テストが落ちる。**
- **D3 — マウスとスマホの手順を両方並べる。** ページは読む人の機械を知らない。同じなら 1 つにする。
- **D4 — README に図を 3 つと入口を置く。**

Tier: Fact (原則 #29)。

## Consequences

- ヘルプや絵を直した人は `pnpm gen:help` を 1 回走らせる。忘れるとテストが教える。
- **払うもの:** 作った絵のファイルが 70 ほど増える。
- (ADR-253 で取り下げ) 手順は英語だけである。

### 検証 (証拠)

- `src/HelpPage.test.js` — 置いてあるページと絵が、いま作る物と同じこと。リンクと絵が在ること。
- goal ごとの支えの正本は `docs/gsn/adr-252-the-help-is-read-on-github-too.gsn`。

## References

- ADR-249 (やりたいことから引くヘルプ), ADR-251 (絵と図), ADR-245 (型を元から作り、差を検査が落とす)
