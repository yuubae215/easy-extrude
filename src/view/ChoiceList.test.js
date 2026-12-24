import { test } from 'node:test'
import assert from 'node:assert/strict'
import { PLAIN_LIST_MAX, needsSearch, matchingChoices } from './ChoiceList.js'

const list = (n) => Array.from({ length: n }, (_, i) => ({ value: `v${i}`, label: `Thing ${i}` }))

test('短い一覧はブラウザの選択欄、長い一覧は検索できる一覧 (#498)', () => {
  assert.equal(needsSearch([]), false)
  assert.equal(needsSearch(list(PLAIN_LIST_MAX)), false)
  assert.equal(needsSearch(list(PLAIN_LIST_MAX + 1)), true)
})

test('検索は語の順と大文字小文字を問わず、空なら全部、無ければ 0 件', () => {
  const options = [{ value: 'a', label: 'Supply bin (bulk workpieces)' }, { value: 'b', label: 'Output tray' }, { value: 'c', label: 'Origin (Supply bin)' }]
  assert.deepEqual(matchingChoices(options, '  ').map(o => o.value), ['a', 'b', 'c'])
  assert.deepEqual(matchingChoices(options, 'BIN supply').map(o => o.value), ['a', 'c'])
  assert.deepEqual(matchingChoices(options, 'conveyor'), [])
})
