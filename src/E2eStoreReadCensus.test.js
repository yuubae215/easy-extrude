/**
 * No e2e file hands `page.evaluate` an async function.
 *
 * Chromium 141 (CI's) can garbage-collect the promise an awaited evaluate waits
 * on, and Playwright reports it as a navigation that never happened. It failed
 * main twice on 2026-12-24/25, in whichever spec happened to be running, so
 * fixing the spec that failed left the next one waiting. The population here is
 * every file in `e2e/`; read and act through `e2e/uiStore.js` (`store`, `settled`).
 *
 * Cannot see: a plain function whose return value is a promise.
 */
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync, readdirSync } from 'node:fs'
import { join } from 'node:path'
import { repoPath, stripCommentsFlat } from './census/sources.js'

const ASYNC_EVALUATE = /\bevaluate(?:Handle)?\(\s*async\b/

test('e2e は evaluate に async 関数を渡さない (uiStore.js の store / settled を使う)', () => {
  const dir = repoPath('e2e')
  const files = readdirSync(dir).filter(f => f.endsWith('.js'))
  assert.ok(files.length > 50, `e2e の抽出が空振りしている (${files.length} 件)`)
  assert.match('page.evaluate(async () => {})', ASYNC_EVALUATE)
  const offenders = files.filter(f => ASYNC_EVALUATE.test(stripCommentsFlat(readFileSync(join(dir, f), 'utf8'))))
  assert.deepEqual(offenders, [], 'ブラウザ側で Promise を待たせている — store() / settled() に替えること')
})
