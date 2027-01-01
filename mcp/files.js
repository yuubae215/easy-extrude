/**
 * The files the server may reach: requirements files in the folders it was started with, read,
 * and copies beside them, written once (ADR-263 D3). A file that is there is never written over,
 * so nothing an AI does here can take away what a person made.
 */
import { readFileSync, readdirSync, realpathSync, statSync, writeFileSync } from 'node:fs'
import { basename, dirname, extname, isAbsolute, join, relative, resolve, sep } from 'node:path'
import { readEquipmentFile } from '../src/context/Equipment.js'

/** More than this is not a folder of cells; the AI is told that the list was cut. */
const MOST_FILES = 200
/** No requirements file is near this: a STEP shape is packed. */
const MOST_BYTES = 64 * 1024 * 1024

const isCell = source => String(source?.version ?? '').startsWith('context/')

/** @param {string[]} dirs  the folders, as they were named at the start */
export function filesIn(dirs) {
  const roots = dirs.map(d => realpathSync(resolve(d)))
  const inside = path => roots.some(root => { const way = relative(root, path); return way !== '' && way !== '..' && !way.startsWith(`..${sep}`) && !isAbsolute(way) })

  /** The real path of a file somebody named, once it is known to be in a folder of ours. */
  function real(name) {
    const at = (isAbsolute(name) ? [name] : roots.map(root => join(root, name))).flatMap(path => { try { return [realpathSync(path)] } catch { return [] } })
    const path = at.find(inside)
    // The same words for a file that is not there and one that is not ours: what lies outside is not told.
    if (!path || extname(path).toLowerCase() !== '.json') throw new Error(`There is no "${name}" among the .json files of ${roots.join(', ')}.`)
    return path
  }

  function read(path) {
    if (statSync(path).size > MOST_BYTES) throw new Error(`${basename(path)} is too big to be a requirements file.`)
    try { return JSON.parse(readFileSync(path, 'utf8')) } catch (err) { throw new Error(`${basename(path)} cannot be read: ${err.message}`) }
  }

  /** Every .json file of the folders that can be read, by its path in its folder. */
  function* all() {
    for (const root of roots) {
      const names = readdirSync(root, { recursive: true, withFileTypes: true })
        .filter(e => e.isFile() && extname(e.name).toLowerCase() === '.json').map(e => relative(root, join(e.parentPath, e.name)))
        .filter(name => !name.split(sep).some(part => part.startsWith('.') || part === 'node_modules')).sort()
      for (const name of names) {
        let source = null
        try { source = read(join(root, name)) } catch { continue }   // not JSON, so none of ours
        yield { name, source }
      }
    }
  }

  return {
    roots,

    /** Every requirements file, by its path in the folder. */
    list() {
      const found = []
      for (const { name, source } of all()) {
        if (!isCell(source)) continue
        if (found.length === MOST_FILES) return { files: found, cut: true }
        found.push(name)
      }
      return { files: found, cut: false }
    },

    /** The equipment lists that lie in the folders, as the app exports them (ADR-258). */
    equipment: () => [...all()].flatMap(({ name, source }) => { const list = readEquipmentFile(source); return list ? [{ name, ...list }] : [] }),

    /** @param {string} name @returns {{path: string, changed: number, source: () => object}}  `changed` tells one state of the file from the next */
    open(name) {
      const path = real(name)
      return { path, changed: statSync(path).mtimeMs, source: () => {
        const source = read(path)
        if (!isCell(source)) throw new Error(`${basename(path)} is not a requirements file: in the app, Save → Save project makes one.`)
        return source
      } }
    },

    /** Write a copy beside the file, under the first free name. @returns {string} its path */
    writeBeside(path, copy) {
      const stem = basename(path, extname(path)).replace(/\.ai-\d+$/, '')
      for (let n = 1; ; n++) {
        const to = join(dirname(path), `${stem}.ai-${n}.json`)
        try {
          writeFileSync(to, `${JSON.stringify(copy, null, 2)}\n`, { flag: 'wx' })
          return to
        } catch (err) { if (err.code !== 'EEXIST') throw err }
      }
    },
  }
}
