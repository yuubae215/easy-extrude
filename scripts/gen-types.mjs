#!/usr/bin/env node
/**
 * The types of the project's data, from the schemas that say its shape (ADR-245).
 * `pnpm gen:types` writes them; `src/schema/GeneratedTypes.test.js` asks that they are the
 * schemas' own. The generator is the one the BFF already has for the grasp contract.
 */
import { readFileSync, writeFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { fileURLToPath } from 'node:url'

const root = new URL('../', import.meta.url)
/** Schema → the types made of it. */
export const GENERATED = Object.freeze({
  'schema/context-0.7.schema.json': 'src/types/context-doc.d.ts',
  'schema/layout-1.1.schema.json':  'src/types/layout-doc.d.ts',
  'schema/scene-1.5.schema.json':   'src/types/scene-file.d.ts',
})

export async function typesOf(schemaPath) {
  const { compile } = createRequire(new URL('server/package.json', root))('json-schema-to-typescript')
  const schema = JSON.parse(readFileSync(new URL(schemaPath, root), 'utf8'))
  return compile(schema, schema.title ?? 'Schema', {
    additionalProperties: false,
    bannerComment: `/** Made from ${schemaPath} by \`pnpm gen:types\` (ADR-245). Change the schema, not this file. */`,
  })
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  for (const [schema, out] of Object.entries(GENERATED)) writeFileSync(new URL(out, root), await typesOf(schema))
}
