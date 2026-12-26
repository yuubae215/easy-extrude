# 211. 承認は、値が描かれている所でする — `awaiting approval` を押すと、3D の下にその値が出る

- Status: Accepted (2026-12-26 — 当事者が判断カードで「同じバーで承認まで」を選んだ)
- Date: 2026-12-26
- Deciders: yuubae215 (#514 の「このワークフロー分かりづらい いろんなパネルを渡り歩くから」という指摘、案の選択), Claude (起票・実装)
- 状態台帳: `docs/STATE_LEDGER.md` の「試すバー」を「値のバー」に替えた
- Retires: なし — Matrix と Cluster は残り、承認の決まりも変わらない。押し先が 1 つ替わるだけ
- Supersedes / Superseded by: ADR-193 D3 (変数の「そこへ」は Matrix の行) のうち、承認待ちの変数の行き先を替える。ADR-201 D5 と ADR-209 の続き

## Context — Goal と力学

### Goal (性質)

> **承認を待つ値は、「待っている」と書いてある所から 1 回押せば、3D で効果を見ながら承認できる。**

### 力学

1. 見本 Robot Cell — Multi-party Conflict をスマホの幅で通すと、承認まで 5 回押し、左のパネル・Matrix・Cluster を通った
   (2026-12-26)。`awaiting approval` を押して着く Matrix には、承認するボタンが無い。
2. ADR-209 のバーは値の案が無いときのもので、案が在るこの流れは短くならなかった。
3. 承認には順番が在る。複数の変数をまとめて決める段は、1 つずつの衝突が先に済むのを待つ (ADR-049)。

## Options considered

- **A (採用): 試すバーと同じ場所に、案の値と `Approve` を出す。**
- **B: 着く先を Cluster の行に替える。** 押す回数は同じ 4 回になるが、Matrix と Cluster の違いを知る必要が残る。却下 (当事者の選択)。

## Decision

- **D1 — 承認待ちの変数を押すと、3D の下に承認のバーが出る。** Document タブの `awaiting approval ▸` と Properties の
  `Review and approve ▸` のどちらからも同じ。案がまだ無い変数 (`in conflict ▸`) は、今までどおり Matrix の行へ行く。
- **D2 — バーは、承認するのに要ることを 1 か所に並べる。** 値、変数の説明、その値が置く物 (名前を押すと 3D で見える —
  ADR-209 D2)、検査の答え、誰がなぜ提案したか、`Approve`。3D に描いてあるのは案の値そのものなので、仮の絵は足さない。
- **D3 — 順番はバーが進める。** 先に済ませる段が在ればそれを出し、承認すると次の段に替わり、最後の段で閉じる。残りの数を見出しに
  出す。Undo で前の段に戻る。全部の段は `All steps ▸` で Cluster に出る。
- **D4 — 値のバーは 1 つ。** 試すバーと承認のバーは同じ場所の 2 つの種類 (`context.valueBar.kind`) で、2 つが同時に開く
  状態は書けない。要求パネルとも同時に開かない。誰が承認できるかは Cluster の `Approve` と同じ決まり (ADR-199) のまま。

Tier: Fact (原則 #30)。

## Consequences

- 承認まで 5 回が 4 回 (Scene、Document、`awaiting approval`、`Approve`)、通る所は 3 つから 2 つになる。まとめて決める段は、続けて
  もう 1 回押すだけになる。
- 要求パネルを開いたまま承認待ちの変数を押すと、パネルはバーに替わる。
- **払うもの:** Matrix の行を見たいときは、`All steps ▸` から Matrix タブへもう 1 回押す。

### 検証 (証拠)

- `src/context/StepToApprove.test.js` — 先に済ませる段・案の無い段・済んだ段・循環。
- `e2e/approve-value.spec.js` — 2 周の、押す・3D で見る・承認・次の段・Undo、`All steps`、別の文書。
- `e2e/dead-ends.spec.js` / `e2e/properties-dead-ends.spec.js` — どちらの入口からも着き、3 つのパネルの言葉が揃うこと。
- goal ごとの支えの正本は `docs/gsn/adr-211-approve-where-the-value-is-drawn.gsn`。
