/**
 * `.gsn` の `summary "…"` 行から本文だけを取り出す (check-gsn-debt.mjs が使う)。
 *
 * 2026-12-07 に切り出した理由: 検査の中の正規表現が `"([\s\S]*)"?` と**貪欲**で、
 * 行末の閉じ `"` まで本文に入れていた。そのため要約の最後に書いた満期
 * (`… 満期=GREP:path::UR20"`) は regex が `UR20"` になって一度も反応せず、
 * 13 本の木の 48 件が条件を満たしても緑のまま黙っていた — 満期の検査そのものが
 * 「退役の腐敗は違反を見逃すのではなく緑を出す」(原則 #32 / ADR-103) を踏んでいた。
 * 問い所 = scripts/gsn-summary.test.mjs (`pnpm test:gsn-debt` が先に走らせる)。
 *
 * @param {string} line 字下げを落とした 1 行
 * @returns {string|null} summary 行なら本文 (閉じ `"` を含まない)、そうでなければ null
 */
export function summaryText(line) {
  const m = /^summary\s+"([\s\S]*?)"?$/.exec(line)
  return m ? m[1] : null
}
