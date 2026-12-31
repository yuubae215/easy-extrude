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

There is one so far. `pose_is_clear`: solids standing still in one frame, in mm. Is every `moving` one farther than
`keepAway` from every `standing` one, but for the pairs that `mayTouch`? See `schema/` and `examples/`.

## Writing a function

A package with one export, for a browser or node:

```js
export async function answer(question) { /* … */ return { contractVersion: 1, question: 'pose_is_clear', status: 'pass', /* … */ } }
```

- It reads the question and nothing of the program that asks. `packages/proof-rapier` is one, in one file.
- Anything heavy is loaded inside `answer`'s own package; the app loads the package itself only when somebody presses.
- When it cannot answer, it says `blocked` and a `reason` in words for a person. When it throws, hangs, or sends something
  else, the app says that it cannot tell.
- Try it against the schemas as `packages/proof-rapier/test` does.

To change the contract, edit the schema and raise `contract-version.json` (ADR-259).
