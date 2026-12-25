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

/**
 * Run `body` like `store`, and when it returns a promise wait for it to settle:
 * its answer comes back, its rejection is thrown here. The page keeps the outcome
 * and this side polls for it, so no promise is left waiting in the protocol.
 */
export async function settled(page, body) {
  const key = `act${++acts}`
  await store(page, `
    const acts = (globalThis.__uiActs ??= {})
    const act = acts[${JSON.stringify(key)}] = { done: false }
    Promise.resolve((() => { ${body}
    })()).then(
      value => { act.value = value; act.done = true },
      error => { act.error = String(error?.stack ?? error); act.done = true })`)
  for (;;) {
    const act = await page.evaluate((key) => {
      const act = globalThis.__uiActs[key]
      return act.done ? { done: true, value: act.value, error: act.error } : { done: false }
    }, key)
    if (act.error) throw new Error(act.error)
    if (act.done) return act.value
    await page.waitForTimeout(20)
  }
}
let acts = 0

/** Put the store on the page as `window.__ui`, for a spec that reads it synchronously itself. */
export const exposeStore = (page) => store(page, 'window.__ui = globalThis.__uiStoreModule.useUIStore')
