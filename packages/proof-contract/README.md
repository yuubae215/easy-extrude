# @easy-extrude/proof-contract

What a **proof function** is asked, and what it answers. The source of truth is JSON Schema; it depends on nothing.

A proof function takes a question and answers `pass`, `fail` or `blocked` (no answer, and why), with its evidence:

| Field | What it says |
|---|---|
| `by` | the package and its version |
| `method` | how it was found: a formula, geometry, a simulation, sampling, a measurement; the tool's name and a link |
| `numbers` | what was measured, against what was needed, between what |
| `assumes` | what it took as given |
| `leavesOut` | what it did not look at |

An answer without one of them is not an answer.

## The questions

Things stand still in one frame, in mm. See `schema/` and `examples/`.

- `pose_is_clear`: is every `moving` solid farther than `keepAway` from every `standing` one, but for the pairs that `mayTouch`?
- `gap_between`: is the shortest distance between `one` thing and the `other` at least `needed`?

## Writing a function

A package with one export, for a browser or node:

```js
export async function load() {
  /* bring what is heavy, once */
  return question => ({ contractVersion: 2, question: question.question, status: 'pass' /* … */ })
}
```

- It reads the question and nothing of the program that asks. `packages/proof-rapier` is one, in one file.
- Once loaded it answers at once, without a promise: while values are tried, one question is asked hundreds of times.
- Anything heavy is loaded by `load`; the app loads the package itself only when a document or a press asks it something.
- When it cannot answer, it says `blocked` and a `reason` in words for a person. When it throws or sends something
  else, the app says that it cannot tell. It must end: a check runs beside the app's own.
- To have it answer checks of a document, add it to `LOADERS` in `src/context/ProofFunctions.js` (ADR-262). The document
  holds its name, never its code.
- Try it against the schemas as `packages/proof-rapier/test` does.

To change the contract, edit the schema and raise `contract-version.json` (ADR-259).
