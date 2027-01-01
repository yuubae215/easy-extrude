#!/usr/bin/env node
/**
 * `node mcp/index.js [--dir <folder>]…` — the MCP server over stdio (ADR-263). Without `--dir` it
 * reaches the folder it was started in. stdout belongs to the protocol; what goes wrong is said on stderr.
 */
import { serveStdio } from '@modelcontextprotocol/server/stdio'
import { createServer } from './server.js'

function dirsFrom(args) {
  const dirs = []
  for (let i = 0; i < args.length; i++) {
    if (args[i] !== '--dir' || !args[i + 1]) throw new Error('usage: easy-extrude-mcp [--dir <folder>]…')
    dirs.push(args[++i])
  }
  return dirs.length ? dirs : [process.cwd()]
}

try {
  const dirs = dirsFrom(process.argv.slice(2))
  createServer({ dirs })   // a folder that is not there is said now, not at the first question
  void serveStdio(() => createServer({ dirs }))
} catch (err) {
  console.error(err.message)
  process.exit(1)
}
