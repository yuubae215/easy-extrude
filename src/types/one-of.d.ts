type KeysOfAny<U> = U extends unknown ? keyof U : never

/**
 * One of several shapes, where a key that only another shape has reads as `undefined`.
 * So an answer can be asked `if (answer.blockedBy)` before it is known which one it is.
 */
export type OneOf<U, All = U> = U extends object
  ? U & { [K in Exclude<KeysOfAny<All>, keyof U>]?: undefined }
  : U
