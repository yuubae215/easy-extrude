# 245. データの型は、schema から作る

- Status: Accepted (2026-12-30 — 当事者の返事「データの型定義は直しましょう」)
- Date: 2026-12-30
- Deciders: yuubae215 (依頼), Claude (範囲と作り方の選び方・起票・実装)
- 状態台帳: 新しい状態は無い
- Retires: none
- Supersedes / Superseded by: none

## Context — Goal と力学

### Goal (性質)

> **要件の文書を扱うコードで、欄の名前や値の種類を書き間違えたら、動かす前に分かる。**

### 力学

1. 正本の文書は、コードでは `object` とだけ書かれていた。型検査は `src/domain` だけを見ていた (画面側 533 ファイルのうち、読み込み先を足して 92)。
2. 形の決まりは `schema/*.json` に在り、テストが守っている。手で型を書くと、同じことが 2 か所になる (§1.1)。

## Options considered

- **A (採用): schema から型を作り、文書を読み書きするコードを検査に入れる。**
- **B: 型を手で書く。** schema とずれる。却下。
- **C: TypeScript へ書き直す。** 全ファイルが動き、レビューできない。却下。
- **D: 一度に全部を検査に入れる。** 画面と three.js の側は別の種類の仕事で、文書の安全は増えない。却下。

## Decision

- **D1 — `pnpm gen:types` が schema から `src/types/*.d.ts` を作る。** 型のファイルは手で直さない。schema と違えばテストが落ちる。
- **D2 — メモリの文書は `ContextDoc`、保存するファイルは `ProjectFile`。** 前者は画面だけの物 (`onScreen`) を持たない (ADR-243)。
- **D3 — `src/context` `src/layout` `src/command` `src/robotics` と、文書とファイルを読み書きするサービスを型検査に入れる。** 「A か B のどちらか」の答えは `OneOf` で書く。
- **D4 — 画面の側 (`SceneService`、コントローラ、表示) はまだ入れない。** `SceneService` は先頭に `@ts-nocheck` と書いて、そう言う。

Tier: Fact (原則 #29)。

## Consequences

- 検査が見るファイルは 92 から 241 になった。
- 検査に入れて見つけた、schema とコードの食い違いは 1 つ: 文書の `kpiCatalog` を検査は読むが、schema には無かった。schema に足した (省ける欄なので、今のファイルはそのまま開く)。
- 動きは変えていない。
- **払うもの:** 値が無いかもしれない所 (`null`) は、まだ検査しない。
- **払うもの:** schema を変えたら `pnpm gen:types` を 1 回走らせる。

### 検証 (証拠)

- `src/schema/GeneratedTypes.test.js` — 型が schema から作ったものと同じこと。
- `src/schema/ContextSchema.test.js` — `kpiCatalog` を持つ文書が schema に合うこと。
- goal ごとの支えの正本は `docs/gsn/adr-245-the-types-of-the-data-come-from-its-schema.gsn`。

## References

- ADR-021 (座標の型), ADR-064 (schema), ADR-243 (要件ファイル 1 つ)
