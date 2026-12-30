import { test, expect } from '@playwright/test'
import { openRequirementsOnly } from './requirementsOnly.js'

/**
 * Every entrance on an emptied scene — ADR-189 D6 (its "other entrances may still
 * assume an object" branch, closed by sweeping them).
 *
 * The population is DERIVED, not listed: every registered callback that takes no
 * argument (原則 #31 — a hand-written list would pass forever on the entrances it
 * forgot). Each one runs on an emptied scene and must raise no page error. A
 * callback that legitimately puts objects back (adds a box, undoes the delete,
 * loads a demo) must be DECLARED in `FILLS_THE_SCENE` — an undeclared one that
 * fills the scene fails here, so a new entrance cannot slip past the sweep by
 * quietly un-emptying the scene for the ones after it.
 *
 * Run twice: with no document, and with a requirements file open (the case the
 * PR #512 review found — the grasp search fell to the document's bodies).
 */

/** Callbacks that put objects back on purpose. Re-emptied after each. */
const FILLS_THE_SCENE = new Set([
  'outlinerOnAdd',          // + Add / the empty-scene card's "Add a box"
  'onAddPersonToFlow',      // the Flow picture's "+ a new person" (ADR-248 D3)
  'onUndoClick',            // undoes the delete
  'onStartEmptyProject',    // seeds the default Cube — at once when there is nothing
                            // to lose, after "Replace the current scene?" otherwise
])
// (The guided story always asks first, so on its own it puts nothing back; the
// sweep leaves the question unanswered.)

/** Callbacks a sweep cannot call bare: they open a native file picker. */
const NEEDS_A_PERSON = new Set(['onImportJson', 'onImportCtxJson'])

/**
 * Read or press through the store, without a promise pending in the browser.
 * Chromium 141 (CI's) can garbage-collect the promise an evaluate waits on: the
 * call fails with "Promise was collected", which Playwright rewords, like every
 * protocol failure, as "Execution context was destroyed, most likely because of a
 * navigation". No navigation happened. So `boot` puts the store on the page once,
 * every read here is synchronous, and `press` polls a flag for an async callback.
 */
const store = (page, fn, arg) => page.evaluate(([src, arg]) => {
  // eslint-disable-next-line no-new-func
  const out = new Function('s', 'arg', src)(globalThis.__sweepStore.getState(), arg)
  if (typeof out?.then === 'function') throw new Error('store() reads synchronously; use press() for an async callback')
  return out
}, [fn, arg])

/** Press one callback; give an async one up to 2 s to settle. */
async function press(page, name, ...args) {
  await store(page, `
    globalThis.__sweepBusy = false
    const r = s.callbacks[arg.name](...arg.args)
    if (typeof r?.then === 'function') {
      globalThis.__sweepBusy = true
      const done = () => { globalThis.__sweepBusy = false }
      r.then(done, done)
    }`, { name, args })
  for (let i = 0; i < 40 && await page.evaluate(() => globalThis.__sweepBusy); i++) await page.waitForTimeout(50)
}

async function emptyTheScene(page) {
  for (let i = 0; i < 40; i++) {
    const left = await store(page, `
      const it = s.outlinerItems.find(x => !x.parentId) ?? s.outlinerItems[0]
      if (!it) return 0
      s.callbacks.outlinerOnDelete(it.id)
      return s.outlinerItems.length`)
    if (!left) break
  }
  await expect.poll(() => store(page, 'return s.outlinerItems.length')).toBe(0)
}

async function boot(page) {
  await page.addInitScript(() => { try { localStorage.setItem('ee_home', 'skip') } catch { /* storage denied */ } })
  // No server in this lane: answer the auth probe as "unavailable" rather than
  // let the dev proxy's 500 read as an error of the sweep.
  await page.route('**/api/auth/token', r => r.fulfill({ status: 503, body: '' }))
  await page.goto('./')
  await expect(page.getByText('Scene Collection', { exact: true })).toBeVisible()
  await page.addScriptTag({ type: 'module', content: `
    import { useUIStore } from '/easy-extrude/src/store/uiStore.js'
    globalThis.__sweepStore = useUIStore` })
  await expect.poll(() => page.evaluate(() => !!globalThis.__sweepStore)).toBe(true)
}

for (const withDocument of [false, true]) {
  test(`every no-argument entrance on an emptied scene raises no error${withDocument ? ' (requirements file open)' : ''}`, async ({ page }) => {
    test.setTimeout(120_000)
    const errors = []
    page.on('pageerror', e => errors.push(e.message))
    await boot(page)
    // No entrance may leave the page. Record it here, with the entrance it followed:
    // Playwright's own words for it also cover failures that are not navigations.
    let current = '(before the sweep)'
    const departures = []
    page.on('framenavigated', f => { if (f === page.mainFrame()) departures.push(`after ${current} → ${f.url()}`) })
    page.on('console', m => { if (m.text().startsWith('[vite]')) departures.push(`after ${current}: ${m.text()}`) })
    let names = []
    try {
      if (withDocument) {
        await openRequirementsOnly(page)
        await expect.poll(() => store(page, 'return !!s.context.docMeta')).toBe(true)
      }
      await emptyTheScene(page)

      names = await store(page, `return Object.keys(s.callbacks).filter(k => typeof s.callbacks[k] === 'function' && s.callbacks[k].length === 0).sort()`)
      expect(names.length).toBeGreaterThan(30)   // the population is real, not an empty loop

      for (const name of names) {
        if (NEEDS_A_PERSON.has(name)) continue
        current = name
        const before = errors.length
        await press(page, name)
        await page.waitForTimeout(100)
        expect(errors.slice(before), `${name} on an emptied scene`).toEqual([])
        const left = await store(page, 'return s.outlinerItems.length')
        if (left > 0) {
          expect(FILLS_THE_SCENE.has(name), `${name} put ${left} object(s) back — declare it in FILLS_THE_SCENE if that is its job`).toBe(true)
          await emptyTheScene(page)
        }
      }
    } catch (e) {
      if (departures.length) e.message += `\nThe page left or its dev server spoke during the sweep:\n  ${departures.join('\n  ')}`
      throw e
    }
    expect(departures.filter(l => l.includes('→')), 'an entrance navigated the page away').toEqual([])
    // The other direction: a declared name that is no longer a callback is a stale
    // row. (Whether a declared one fills the scene can depend on state — see
    // onStartEmptyProject — so the check is on the name, not on the effect.)
    expect([...FILLS_THE_SCENE, ...NEEDS_A_PERSON].filter(n => !names.includes(n)), 'declared but no longer a no-argument callback').toEqual([])
  })
}
