/**
 * Every verb ContextController registers for the screen is called from somewhere
 * on the screen (#483).
 *
 * `onConflictTable` was registered, tested and documented for months while no
 * component called it: the Floor tab told people to raise a conflict and nothing
 * could. A handler with no caller passes every test of the handler, so the
 * population here is the registrations themselves (PHILOSOPHY #31).
 *
 * Cannot see: a caller that exists but is hard to find or never rendered — the
 * e2e lanes (`e2e/raise-conflict*.spec.js`) press the real button.
 */
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { assertDeclarationsExist } from './census/partition.js'
import { collectSources, stripCommentsFlat, relPath, repoPath } from './census/sources.js'

const REGISTRAR = 'src/controller/ContextController.js'

/** Registered but not called from the screen, and why that is known. Remove the row when it gets a caller. */
const NO_CALLER = {
  onOpenDocIntake: 'the intake is opened by onAddVariable and by entering an empty file; this general form has had no caller since before #483',
}

test('ContextController が登録した操作は、どれも登録元以外のコードから呼ばれている', () => {
  const names = [...stripCommentsFlat(readFileSync(repoPath(REGISTRAR), 'utf8')).matchAll(/registerCallback\('(\w+)'/g)].map(m => m[1])
  assert.ok(names.length > 50, `登録の抽出が空振りしている (${names.length} 件)`)

  const callers = collectSources()
    .filter(f => relPath(f) !== REGISTRAR && !/\.test\.jsx?$/.test(f))
    .map(f => stripCommentsFlat(readFileSync(f, 'utf8'))).join('\n')
  const orphans = names.filter(n => !new RegExp(`\\b${n}\\b`).test(callers))
  assert.deepEqual(orphans.filter(n => !(n in NO_CALLER)), [], '画面から呼ばれない操作がある — 入口を作るか、登録ごと消すこと')
  assertDeclarationsExist({
    what: '呼び手の無い操作の例外',
    declarations: Object.entries(NO_CALLER).map(([key, why]) => ({ key, why })),
    exists: key => orphans.includes(key),
    onStale: '呼び手が付いたか登録が消えた — NO_CALLER の行を消すこと',
  })
})
