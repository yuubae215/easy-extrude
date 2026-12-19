/**
 * deferral-removal.mjs — 満期が発火していない DEF 行の削除を問う (Q9 REMOVAL — PR #509 レビュー)
 *
 * ## なぜ要るか
 *
 * 登録簿の行は「何が起きたら閉じるか」を満期 trigger で宣言する。Q2 は**行が在るあいだ**、
 * 満期が来たら落とす。しかし**行を手で消す**経路は誰も見ていなかった — 満期が発火して
 * いないのに行を消せば、宣言した閉じ方と実際に閉じた理由がずれ、そのずれは記録に残らない
 * (原則 #32 — 義務は発火する事象の側に書く / #19)。
 *
 * 1 例目は PR #509: DEF-095 の満期は「`TITLE_ONLY_EXPLANATIONS` から DiscoveryCounters の
 * 例外が消えたとき」だったが、直し方は例外を残したまま理由を書き換え、新しいテストで問う
 * 形だった。直し方は正しく、満期の条件のほうが古くなっていた — それ自体は正当な決着で
 * ある。欠けていたのは、**満期を何で置き換えたか**を書く場所だった。
 *
 * ## 規則
 *
 * base (PR の分岐点) の登録簿に在って HEAD に無い行のうち、機械可読な満期 trigger を持ち、
 * どれも今発火していない行は、base..HEAD のどれかのコミットメッセージに
 *
 *     Retires-DEF: DEF-NNN — <満期の代わりに今それを問う検査>
 *
 * の行が要る。理由の無い行は数えない。散文だけの満期の行は対象外 (機械が発火を判定
 * できないので、削除そのものが宣言になる — 限界として宣言する)。
 *
 * `GONE` の指すファイルごと消えた場合は発火とみなす (パターンが在りえない)。
 *
 * 純粋関数。git と登録簿の読み取りは呼び手 (`check-deferrals.mjs`) が行う。
 */

/** `Retires-DEF: DEF-095 — reason` → Map(id → reason)。理由が空の行は入れない。 */
export function retiredDeclarations(messages) {
  const out = new Map()
  for (const line of messages.split('\n')) {
    const m = /^\s*Retires-DEF:\s*(DEF-\d{3})\s*[—\-:]+\s*(\S.*)$/.exec(line)
    if (m) out.set(m[1], m[2].trim())
  }
  return out
}

/**
 * @param {{id: string, expiry: string}[]} baseRows
 * @param {{id: string}[]} headRows
 * @param {string} messages  base..HEAD のコミットメッセージ全文
 * @param {(expiry: string) => {kind: string, fired: boolean, broken: string|null}[]} evaluate
 * @returns {{id: string, triggers: string}[]} 宣言なしに消された、満期未発火の行
 */
export function unprovenRemovals(baseRows, headRows, messages, evaluate) {
  const present = new Set(headRows.map(r => r.id))
  const retired = retiredDeclarations(messages)
  const out = []
  for (const row of baseRows) {
    if (present.has(row.id) || retired.has(row.id)) continue
    const ts = evaluate(row.expiry)
    if (ts.length === 0) continue                       // 散文だけの満期 — 対象外
    const fired = ts.some(t => t.fired || (t.kind === 'GONE' && t.broken !== null))
    if (!fired) out.push({ id: row.id, triggers: ts.map(t => t.kind).join(', ') })
  }
  return out
}
