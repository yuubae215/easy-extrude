import { readFileSync } from 'node:fs'
import { store } from './uiStore.js'

/**
 * Opens a requirements file that puts nothing in the 3D view: the Simple sample
 * with its layout emptied, brought in through Import like any file. No template
 * has an empty layout any more (ADR-206).
 */
export async function openRequirementsOnly(page) {
  const doc = JSON.parse(readFileSync(new URL('../examples/cell_phase2_context.json', import.meta.url), 'utf8'))
  doc.specification.layout.entities = []
  doc.specification.trace = []
  doc.acceptance = []
  const chooser = page.waitForEvent('filechooser')
  await store(page, 'return s.callbacks.onImportCtxJson()')
  await (await chooser).setFiles({ name: 'requirements-only.ctx.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(doc)) })
}
