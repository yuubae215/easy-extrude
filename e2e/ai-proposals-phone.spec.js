import { test, expect, devices } from '@playwright/test'
import { spawn } from 'node:child_process'
import { copyFileSync, mkdtempSync, readFileSync } from 'node:fs'
import { createInterface } from 'node:readline'
import { store } from './uiStore.js'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

/** What an AI left through the MCP server is opened on a phone, and nothing of it is decided (ADR-263). */
test.use({ ...devices['Pixel 5'] })

/** The copy that the server writes when a client asks it to keep `sets`, with another hand when `more` names one. */
async function leftByAnAi(sets, more = {}) {
  const dir = mkdtempSync(join(tmpdir(), 'ee-ai-'))
  copyFileSync('examples/cell_together_context.json', join(dir, 'cell.json'))
  const server = spawn(process.execPath, ['mcp/index.js', '--dir', dir], { stdio: ['pipe', 'pipe', 'inherit'] })
  try {
    for (const line of [
      { id: 1, method: 'initialize', params: { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 'test', version: '1' } } },
      { method: 'notifications/initialized' },
      { id: 2, method: 'tools/call', params: { name: 'keep_values', arguments: { file: 'cell.json', sets, ...more } } },
    ]) server.stdin.write(`${JSON.stringify({ jsonrpc: '2.0', ...line })}\n`)
    for await (const line of createInterface({ input: server.stdout })) {
      const { id, result } = JSON.parse(line)
      if (id === 2) return readFileSync(JSON.parse(result.content[0].text).wrote)
    }
  } finally { server.kill() }
}

/** As a person does. */
async function openTheFile(page, file) {
  await page.addInitScript(() => { try { localStorage.setItem('ee_home', 'skip'); localStorage.setItem('ee_onboarded', '1') } catch { /* storage denied */ } })
  await page.goto('./')
  await expect.poll(() => store(page, 'return !!s.callbacks.onImportCtxJson')).toBe(true)
  const chooser = page.waitForEvent('filechooser')
  await store(page, 's.callbacks.onImportCtxJson()')
  await (await chooser).setFiles({ name: 'cell.ai-1.json', mimeType: 'application/json', buffer: file })
  await expect.poll(() => store(page, 'return s.context.checks.length')).toBeGreaterThan(0)
}
async function openTheBar(page) {
  const open = page.locator('[data-try-together]')
  if (!await open.isVisible()) await page.getByRole('button', { name: 'Toggle properties panel' }).tap()
  await open.tap()
}

test('the proposals stand in the bar with who left them, and the decided values stay until a person decides', async ({ page }) => {
  test.setTimeout(120_000)
  const file = await leftByAnAi([
    { values: { v_opening: 128, v_lift: 136 }, note: 'fewest changes' },
    { values: { v_opening: 130 }, note: 'one change, one no' },
  ])
  const errors = []
  page.on('pageerror', e => errors.push(e.message))
  await openTheFile(page, file)
  const count = page.locator('[data-many-count]')
  const decided = () => store(page, 'return JSON.stringify([s.context.docMeta, s.context.checks.map(c => [c.ref, c.status])])')
  const before = await decided()
  await openTheBar(page)

  await expect(count).toHaveText('5 of 11 say yes', { timeout: 30_000 })   // it begins with the decided values
  const a = page.locator('[data-value-set="A"]'), b = page.locator('[data-value-set="B"]')
  await expect(a).toContainText('11 / 11', { timeout: 30_000 })
  await expect(b).toContainText('10 / 11')
  await a.tap()
  await expect(count).toHaveText('All 11 say yes', { timeout: 30_000 })
  await expect(page.getByLabel('A note on A')).toHaveValue('AI: fewest changes')
  if (process.env.SHOT) { await page.waitForTimeout(700); await page.screenshot({ path: `${process.env.SHOT}-ai.png` }) }
  expect(await decided()).toBe(before)
  expect(errors).toEqual([])
})

test('a copy with another hand opens with that hand, and its set answers what the AI was told (ADR-267)', async ({ page }) => {
  test.setTimeout(120_000)
  const file = await leftByAnAi([{ values: { v_lift: 136 }, note: 'only the lift changes' }], { equipment: { hand: 'Robotiq 2F-140' } })
  const errors = []
  page.on('pageerror', e => errors.push(e.message))
  await openTheFile(page, file)
  await openTheBar(page)
  await expect(page.locator('[data-many-count]')).toHaveText('10 of 11 say yes', { timeout: 30_000 })
  const a = page.locator('[data-value-set="A"]')
  await expect(a).toContainText('11 / 11', { timeout: 30_000 })
  await a.tap()
  await expect(page.getByLabel('A note on A')).toHaveValue('AI: Robotiq 2F-140: only the lift changes')
  if (process.env.SHOT) { await page.waitForTimeout(700); await page.screenshot({ path: `${process.env.SHOT}-hand.png` }) }
  expect(errors).toEqual([])
})
