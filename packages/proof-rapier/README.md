# @easy-extrude/proof-rapier

A proof function for `pose_is_clear` of `@easy-extrude/proof-contract`: the shortest distance of every pair of solids,
measured by [Rapier](https://rapier.rs) (Apache-2.0), in WebAssembly. Nothing to install beside the package.

```js
import { answer } from '@easy-extrude/proof-rapier'
const { status, numbers } = await answer(question)   // numbers[0] is the nearest pair
```
