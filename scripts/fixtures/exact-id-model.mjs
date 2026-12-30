import { delegatedCompletion } from './delegated-completion.mjs'

const text = message => typeof message?.content === 'string' ? message.content : (message?.content ?? []).map(block => block.text ?? '').join('\n')
const parse = message => { try { return JSON.parse(text(message)) } catch { return { error: text(message) } } }

/** A field of a delegated request, as the Host writes it: `- Label: value`. */
function field(prompt, label) {
  return prompt.match(new RegExp(`^- ${label}: (.+)$`, 'mu'))?.[1]?.trim()
}

/**
 * Script only the delegated workers' decisions for `/mnemon remember` and
 * `/mnemon forget <ID>` (issue #337). The commands, the workers' Host tools,
 * their Views and the Mnemon Native writes are real: the remember worker
 * writes the content it was given, and the forget worker forgets the exact
 * id it was given, in a View of its own that never recalled it.
 */
export function exactIdModel(report) {
  const steps = new Map()
  return request => {
    const messages = request.messages ?? []
    const terminal = delegatedCompletion(request)
    if (terminal === undefined) return 'Isolated Mnemon WebUI test response.'
    const prompt = messages.map(text).join('\n')
    const done = (action, memoryBodyIds, summary) => ({ name: terminal.name, args: terminal.wrap({ action, memoryBodyIds, summary }) })
    const step = (steps.get(terminal.key) ?? 0) + 1
    steps.set(terminal.key, step)
    if (step > 5) return done('failed', [], 'The fixture worker exceeded its bounded steps.')
    const results = messages.filter(message => message.role === 'tool').map(parse)
    if (prompt.includes('Execute this forget request now')) {
      const id = field(prompt, 'Insight ID')
      if (id === undefined) return done('failed', [], 'The fixture could not read the id.')
      if (results.length === 0) {
        report({ event: 'forget', id })
        return { name: 'mnemon_forget', args: { id } }
      }
      const receipt = results.at(-1)
      report({ event: 'forget-receipt', receipt })
      return typeof receipt?.error === 'string'
        ? done('failed', [], receipt.error)
        : done('forgotten', [receipt.memoryBodyId ?? 'default'], `Forgot ${id}.`)
    }
    if (prompt.includes('Execute this remember request now')) {
      return done('skipped', [], 'Remember is a direct mechanical write in 3.0; no writer child runs.')
    }
    return done('skipped', [], 'No background maintenance in this fixture.')
  }
}
