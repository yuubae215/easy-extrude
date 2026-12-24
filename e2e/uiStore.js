/**
 * Run `body` against the app's UI state (`s`) in the page, and return its answer.
 *
 * The page never hands back a promise, so a body that returns one gives
 * `undefined`: start the act here, then wait for what it changes with
 * `expect.poll`. Chromium can garbage-collect the promise an awaited
 * `page.evaluate` is waiting on ("Promise was collected"), and Playwright reports
 * that as "Execution context was destroyed, most likely because of a navigation"
 * with no navigation. It failed main and PR #544 on Chromium 141 (2026-12-24),
 * mostly while a layout was being regenerated.
 */
export async function store(page, body) {
  for (;;) {
    const answer = await page.evaluate((body) => {
      const ui = globalThis.__uiStoreModule
      if (!ui) {
        import('/easy-extrude/src/store/uiStore.js').then(m => { globalThis.__uiStoreModule = m })
        return { ready: false }
      }
      const value = new Function('s', body)(ui.useUIStore.getState())
      return { ready: true, value: value instanceof Promise ? undefined : value }
    }, body)
    if (answer.ready) return answer.value
    await page.waitForTimeout(20)
  }
}
