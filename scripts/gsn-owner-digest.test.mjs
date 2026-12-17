import { test } from 'node:test'
import assert from 'node:assert/strict'
import { parseState, stateOf, digestEvents, renderBody, renderComment, waitKey } from './gsn-owner-digest.mjs'

const decision = { kind: 'owner-decision', file: 'adr-186-x.gsn', ident: 'Recent', summary: '最近使ったもの', due: '2027-01-31', overdue: false }
const trial = { kind: 'owner-trial', file: 'profit-growth.gsn', ident: 'Env', summary: '環境の再現', due: '2027-01-31', overdue: false }
const overdue = w => ({ ...w, overdue: true })

test('本文に書いた状態を次の朝に読み戻せる', () => {
  const body = renderBody('# 一覧\n', [decision, overdue(trial)], '2027-02-01')
  assert.deepEqual(parseState(body), stateOf([decision, overdue(trial)]))
  assert.match(body, /2027-02-01 時点/)
})

test('状態の無い本文 (初回・手で消した) は null', () => {
  assert.equal(parseState(''), null)
  assert.equal(parseState('<!-- gsn-owner-digest-state: {壊れ -->'), null)
})

test('初回はコメントしない — Issue を開くこと自体が知らせ', () => {
  assert.equal(renderComment(digestEvents(null, [decision, overdue(trial)])), '')
})

test('何も変わらない朝はコメントしない (通知は変化があった日だけ)', () => {
  const prev = stateOf([decision, trial])
  assert.equal(renderComment(digestEvents(prev, [decision, trial])), '')
})

test('新しい判断待ちが出た朝はコメントする', () => {
  const events = digestEvents(stateOf([trial]), [decision, trial])
  assert.deepEqual(events.newDecisions.map(waitKey), [waitKey(decision)])
  assert.match(renderComment(events), /新しい判断待ち 1 件/)
})

test('満期を過ぎた朝に 1 回だけコメントし、翌朝は繰り返さない', () => {
  const day1 = digestEvents(stateOf([decision, trial]), [decision, overdue(trial)])
  assert.match(renderComment(day1), /満期を過ぎた待ち 1 件/)
  const day2 = digestEvents(stateOf([decision, overdue(trial)]), [decision, overdue(trial)])
  assert.equal(renderComment(day2), '')
})

test('待ちが片付いただけの朝はコメントしない', () => {
  assert.equal(renderComment(digestEvents(stateOf([decision, trial]), [trial])), '')
})
