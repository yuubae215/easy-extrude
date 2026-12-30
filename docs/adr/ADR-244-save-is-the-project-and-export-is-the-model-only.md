# 244. 保存はプロジェクト、書き出しはモデルだけ

- Status: Accepted (2026-12-30 — 当事者の返事「モデルだけエクスポートとか、データの用途がわかるようにできませんか？」「STEPって圧縮できる方法なんかない？」)
- Date: 2026-12-30
- Deciders: yuubae215 (依頼), Claude (名前と形の選び方・起票・実装)
- 状態台帳: 新しい状態は無い
- Retires: none
- Supersedes / Superseded by: ADR-108 の `Export` / `Import` の名前と並びを替える (入口の数と、動詞で数える決まりはそのまま)

## Context — Goal と力学

### Goal (性質)

> **どのファイルを何に使うかが、押す前に名前で分かる。保存したファイルは、形を変えずに小さい。**

### 力学

1. `Export` に「Scene as JSON」と「Requirements file (.ctx.json)」が並び、形式の名前だけで、どちらが保存か分からなかった。
2. 要件ファイルが画面の物も持つようになり (ADR-243)、続きをするためのファイルは 1 つになった。
3. STEP の形は三角形の数で大きさが決まる。測ると、曲がった形で 1 つ 4.2 MB (頂点 6.6 万)。

## Options considered

- **A (採用): 動詞を `Save` / `Open` に替え、行の名前と説明で用途を言う。**
- **B: `Save` と `Export` を別の入口にする。** 入口が 2 つ増え、ヘッダが伸びる (ADR-108 D2)。却下。
- **C: 形の数字を丸めて小さくする。** 測った長さが変わる。却下。
- **D: 元の STEP を入れて、開くたびに読み直す。** 開くのに 7.6 MB の読み取り器が要る。却下。

## Decision

- **D1 — `Save ▾` は `Save project` と `Export model only`、`Open ▾` は `Open project` と `Import a model`。** それぞれの下に、何に使うかを 1 文で出す。
- **D2 — `Ctrl+S` で保存、`Ctrl+O` で開く。** `Ctrl+E` と `Ctrl+I` はモデルのまま。
- **D3 — 要件が無くても保存できる。** ファイルは画面の物だけを持ち、開くと、要件の無いプロジェクトに戻る。
- **D4 — 取り違えたファイルは、どこから開くかを言う。** 何も変えない。
- **D5 — 保存する STEP の形は、そのままの数を詰め直して圧縮する。** 軸ごと・バイトの桁ごとに並べてから gzip にかける。`Export model only` は、他の道具が読めるように圧縮しない。

Tier: Fact (原則 #11, #15)。

## Consequences

- 測った例では、4.2 MB が 1.2 MB、66 KB が 1.8 KB になった。戻した数は 1 ビットも違わない。
- 圧縮する前のファイルも、そのまま開ける。
- **払うもの:** ADR-243 だけの版は、圧縮した形の入ったファイルを開けない。
- **払うもの:** 保存したファイルの中の形は、人の目では読めない。

### 検証 (証拠)

- `src/context/PackedShape.test.js` — 1 ビットも違わないこと、小さいこと、壊れた形を名指しで断ること。
- `src/context/OnScreenPart.test.js` — 要件の無いプロジェクトの保存と、開いた後。
- `e2e/requirements-file-screen.spec.js`, `e2e/smoke.spec.js` — メニュー、`Ctrl+S`、取り違えの言葉。
- goal ごとの支えの正本は `docs/gsn/adr-244-save-is-the-project-and-export-is-the-model-only.gsn`。

## References

- ADR-108 (入口は動詞で数える), ADR-217 (STEP), ADR-242 (シーンのファイル), ADR-243 (要件ファイル 1 つ)
