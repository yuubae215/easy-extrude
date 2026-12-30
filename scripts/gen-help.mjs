#!/usr/bin/env node
/**
 * gen-help — the app's help as a page to read on GitHub (ADR-252): `docs/HELP.md`,
 * the same in Japanese as `docs/HELP.ja.md` (ADR-253), and the pictures in `docs/help/`.
 *
 * Nothing is written here that the app does not say: the rows are `src/view/HelpTopics.js`, the
 * drawings are drawn by the app's own `HelpFigure.jsx`, and a button's picture is the button's.
 * `src/HelpPage.test.js` fails when the page on disk is not what this makes.
 *
 *   pnpm gen:help
 */
import { mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { createServer } from 'vite'
import { HELP_GROUPS, HELP_LANG, HELP_TOPICS, helpIn, stepPieces } from '../src/view/HelpTopics.js'
import { JAPANESE } from '../src/view/HelpTopicsJa.js'
import { HELP_FIGURES, PANEL } from '../src/view/HelpFigures.js'
import { helpIcon } from '../src/view/HelpIcons.js'
import { COLOR } from '../src/theme/tokens.js'

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..')
const PAGE = Object.freeze({ [HELP_LANG.EN]: 'docs/HELP.md', [HELP_LANG.JA]: 'docs/HELP.ja.md' }), PICTURES = 'docs/help'
const APP = 'https://yuubae215.github.io/easy-extrude/'
const MOUSE = { touch: false, narrow: false }, PHONE = { touch: true, narrow: true }

const safe = s => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
const slug = s => s.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '')
/** What GitHub makes of a heading. */
export const anchor = s => s.toLowerCase().replace(/[^\p{L}\p{N}_\- ]/gu, '').replace(/ /g, '-')

/** Every file of the page: path from the root → its text. @returns {Promise<Map<string, string>>} */
export async function helpPage() {
  const vite = await createServer({ root: ROOT, configFile: false, logLevel: 'error', appType: 'custom', esbuild: { jsx: 'automatic' },
    server: { middlewareMode: true, watch: null, hmr: false, ws: false }, optimizeDeps: { noDiscovery: true, include: [] } })
  let Shapes
  try { ({ Shapes } = await vite.ssrLoadModule('/src/components/Help/HelpFigure.jsx')) } finally { await vite.close() }

  /** @type {Map<string, string>} */
  const files = new Map()

  // A picture stands on the app's own dark ground: GitHub is read on white and on black.
  const iconTag = word => {
    const svg = helpIcon(word)
    if (!svg) return ''
    const path = `${PICTURES}/icon-${slug(word)}.svg`
    files.set(path, `<svg xmlns="http://www.w3.org/2000/svg" width="20" height="20" viewBox="0 0 20 20" color="${COLOR.textPrimary}"><rect width="20" height="20" rx="4" fill="${COLOR.surfaceRaised}"/>${svg.replace('<svg ', '<svg x="2" y="2" ')}</svg>\n`)
    return `<img src="help/icon-${slug(word)}.svg" width="18" alt=""> `
  }
  const words = said => stepPieces(said).map(p => (
    p.kind === 'text' ? safe(p.text) : p.kind === 'key' ? `<kbd>${safe(p.text)}</kbd>` : `${iconTag(p.text)}<b>${safe(p.text)}</b>`)).join('')

  const drawing = (say, id, touch) => {
    const cells = HELP_FIGURES[id](touch).map((panel, i) => {
      const w = panel.wide ? 2 * PANEL.w : PANEL.w, path = `${id}-${touch ? 'finger' : 'mouse'}-${i + 1}.svg`
      files.set(`${PICTURES}/${path}`, `<svg xmlns="http://www.w3.org/2000/svg" width="${w * 2}" height="${PANEL.h * 2}" viewBox="0 0 ${w} ${PANEL.h}" font-family="system-ui, sans-serif"><rect width="${w}" height="${PANEL.h}" rx="4" fill="${COLOR.surfaceSunken}"/>${renderToStaticMarkup(createElement(Shapes, { shapes: panel.shapes }))}</svg>\n`)
      return `<td><img src="help/${path}" width="${panel.wide ? 400 : 200}" alt=""><br>${words(say.says(panel.says))}</td>`
    })
    return `<table><tr>${cells.join('')}</tr></table>`
  }

  for (const [lang, path] of Object.entries(PAGE)) {
    const say = helpIn(lang), { file, app, intro, mouse: withMouse, phone: onPhone } = say.page
    const steps = (topic, facts) => [
      ...(HELP_FIGURES[topic.id] ? [drawing(say, topic.id, facts.touch), ''] : []),
      ...say.row(topic).steps(facts).map((s, i) => `${i + 1}. ${words(s)}`)]
    const want = topic => say.row(topic).want
    const lines = [
      '<!-- Made by `pnpm gen:help` from src/view/HelpTopics.js and HelpTopicsJa.js. Do not edit here. -->', '',
      `# ${file}`, '',
      lang === HELP_LANG.EN ? `English · [${JAPANESE}](HELP.ja.md)` : `[English](HELP.md) · ${JAPANESE}`, '',
      `${words(intro[0])}[${app}](${APP})${words(intro[1])}`, '']
    for (const g of HELP_GROUPS) {
      lines.push(`**${say.group(g)}**`, '', ...HELP_TOPICS.filter(t => t.group === g).map(t => `- [${want(t)}](#${anchor(want(t))})`), '')
    }
    for (const g of HELP_GROUPS) {
      lines.push('---', '', `## ${say.group(g)}`, '')
      for (const t of HELP_TOPICS.filter(t => t.group === g)) {
        const mouse = steps(t, MOUSE), phone = steps(t, PHONE)
        lines.push(`### ${want(t)}`, '')
        if (mouse.join() === phone.join()) lines.push(...mouse, '')
        else lines.push(`**${withMouse}**`, '', ...mouse, '', `**${onPhone}**`, '', ...phone, '')
      }
    }
    files.set(path, `${lines.join('\n').trimEnd()}\n`)
  }
  return files
}

/** The files on disk that the page is made of. @returns {Map<string, string>} */
export function helpPageOnDisk() {
  const read = path => /** @type {[string, string]} */ ([path, readFileSync(join(ROOT, path), 'utf8')])
  return new Map([...Object.values(PAGE).map(read), ...readdirSync(join(ROOT, PICTURES)).map(f => read(`${PICTURES}/${f}`))])
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const files = await helpPage()
  rmSync(join(ROOT, PICTURES), { recursive: true, force: true })
  mkdirSync(join(ROOT, PICTURES), { recursive: true })
  for (const [path, text] of files) writeFileSync(join(ROOT, path), text)
  console.log(`gen-help: ${files.size} files`)
}
