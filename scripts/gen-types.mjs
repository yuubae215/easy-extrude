#!/usr/bin/env node
/**
 * The types of the project's data, from the schemas that say its shape (ADR-245).
 * `pnpm gen:types` writes them; `src/schema/GeneratedTypes.test.js` asks that they are the
 * schemas' own. The generator is the one the BFF already has for the grasp contract.
 *
 * The names a requirements file may use are made from its schema too (`FIELDS`), small
 * enough for the app to hold: `src/context/UnknownFields.js` reads them when a file is opened.
 */
import { readFileSync, writeFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { fileURLToPath } from 'node:url'

const root = new URL('../', import.meta.url)
/** Schema → the types made of it. */
export const GENERATED = Object.freeze({
  'schema/context-0.8.schema.json': 'src/types/context-doc.d.ts',
  'schema/layout-1.2.schema.json':  'src/types/layout-doc.d.ts',
  'schema/scene-1.6.schema.json':   'src/types/scene-file.d.ts',
})

export async function typesOf(schemaPath) {
  const { compile } = createRequire(new URL('server/package.json', root))('json-schema-to-typescript')
  const schema = JSON.parse(readFileSync(new URL(schemaPath, root), 'utf8'))
  return compile(schema, schema.title ?? 'Schema', {
    additionalProperties: false,
    bannerComment: `/** Made from ${schemaPath} by \`pnpm gen:types\` (ADR-245). Change the schema, not this file. */`,
  })
}

/** The names a requirements file may use, and the file that holds them. */
export const FIELDS = Object.freeze({ schema: 'schema/context-0.8.schema.json', out: 'src/context/documentFields.json' })

const mapValues = (object, f) => Object.fromEntries(Object.entries(object).map(([key, value]) => [key, f(value)]))

/** What a schema says about names, and what tells one form from another; nothing else. */
function names(node) {
  const out = {}
  if (node.$ref) return { $ref: node.$ref.replace('#/$defs/', '') }
  const kept = ['properties', 'items', 'oneOf', 'type', 'enum', 'const', 'additionalProperties']
  const other = Object.keys(node).filter(key => ['anyOf', 'allOf', 'patternProperties', 'if', 'not', 'unevaluatedProperties'].includes(key) &&
    JSON.stringify(node[key]).includes('"properties"'))
  if (other.length > 0) throw new Error(`names(): ${other} of a schema is not read here (it reads ${kept})`)
  if (node.type !== undefined) out.type = node.type
  if (node.const !== undefined) out.enum = [node.const]
  else if (node.enum) out.enum = node.enum
  if (node.properties) out.properties = mapValues(node.properties, names)
  if (node.additionalProperties === false) out.closed = true
  else if (typeof node.additionalProperties === 'object') out.values = names(node.additionalProperties)
  if (node.items) out.items = names(node.items)
  if (node.oneOf) out.oneOf = node.oneOf.map(names)
  return out
}

export function fieldsOf(schemaPath) {
  const schema = JSON.parse(readFileSync(new URL(schemaPath, root), 'utf8'))
  const madeFrom = `Made from ${schemaPath} by pnpm gen:types. Change the schema, not this file.`
  return `${JSON.stringify({ $comment: madeFrom, ...names(schema), $defs: mapValues(schema.$defs, names) }, null, 1)}\n`
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  for (const [schema, out] of Object.entries(GENERATED)) writeFileSync(new URL(out, root), await typesOf(schema))
  writeFileSync(new URL(FIELDS.out, root), fieldsOf(FIELDS.schema))
}
