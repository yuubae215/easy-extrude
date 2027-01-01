# MCP server: an AI looks for values, you decide

Connect an AI app on your computer (Claude Code, Claude Desktop) to your work cells. The AI tries values, asks every requirement and check at once, and leaves the sets worth comparing in **a copy** of your file. You open the copy in easy-extrude, also on a phone, and decide. Your own file is never changed. Design: [ADR-263](../docs/adr/ADR-263-an-ai-tries-values-and-a-person-decides.md).

## Set up

Needs Node.js ≥ 20, pnpm ≥ 10 and this repository (`git clone`, then `pnpm install`).

Put the files the AI may read in one folder. In the app, **Save → Save project** makes such a file. To try it first, copy `examples/cell_together_context.json` there.

**Claude Code**

```bash
claude mcp add easy-extrude -- node /path/to/easy-extrude/mcp/index.js --dir /path/to/cells
```

**Claude Desktop** — Settings → Developer → Edit Config, then restart the app:

```json
{
  "mcpServers": {
    "easy-extrude": {
      "command": "node",
      "args": ["/path/to/easy-extrude/mcp/index.js", "--dir", "/path/to/cells"]
    }
  }
}
```

`--dir` may be given more than once. Nothing outside these folders can be read or written.

## Ask

> In cell_together_context.json, find two sets of values where every answer is yes, or as many as possible. Keep the opening at 130 mm or less. Leave both for me to compare.

Then open the new file (`cell_together_context.ai-1.json`) in the app with **Open → Open project** and press **Try values together**. The sets stand there as A, B, …, each with a note that begins with `AI:`.

## Tools

| Tool | What it does | Writes |
|---|---|---|
| `list_cells` | The files in the folders | – |
| `read_cell` | The values, their ranges, every answer now, what nobody has measured | – |
| `try_values` | Every answer with other values | – |
| `find_values` | The fewest changes that make every answer yes; up to 45 s | – |
| `keep_values` | Leaves sets of values, each with a note | a new copy |

There is no tool that decides or approves.

## What it does not do

- It does not run on a phone or from claude.ai in a browser: the server runs on your computer.
- It moves values. It does not add things to the cell or place them anew.
