/**
 * QuestionWords — the sentences of the open questions, each said once (#498). Pure.
 *
 * A question's prompt is "what is missing — why it matters / what to answer".
 * Questions of one rule share the second half word for word: five requirements
 * without an owner printed the same 130 characters five times. The first of them
 * says it; the others keep only what is theirs.
 */

const JOIN = ' — '

/**
 * @template {{prompt: string}} Q
 * @param {readonly Q[]} form  the questions, in screen order
 * @returns {{question: Q, lead: string, why: string|null}[]}
 *   `why` is null where the prompt has no second half, or an earlier row said it
 */
export function questionRows(form) {
  const said = new Set()
  return form.map(question => {
    const at = question.prompt.indexOf(JOIN)
    if (at < 0) return { question, lead: question.prompt, why: null }
    const why = question.prompt.slice(at + JOIN.length)
    const repeated = said.has(why)
    said.add(why)
    return { question, lead: question.prompt.slice(0, at), why: repeated ? null : why }
  })
}
