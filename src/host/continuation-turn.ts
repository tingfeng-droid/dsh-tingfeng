import { AsyncLocalStorage } from 'node:async_hooks'
import { appendFileSync, readFileSync, writeFileSync } from 'node:fs'
import { homedir, tmpdir } from 'node:os'
import { join } from 'node:path'
import type { HostAgent, HostPreStepDecision, HostSubagentRun, HostUserMessage } from './dsh.ts'
import { isChildOf } from './dsh.ts'
import { createPluginMessage } from './plugin-message.ts'

/** The user turn that ends a refused delegated child's tool continuations. */
export const CONTINUATION_TEXT = 'Continue from the tool results above.'

/** How a server reports a chat template that found no user query (Ollama, vLLM and others). */
const NO_USER_QUERY = /no user query found in messages/iu

/** How the adapter reports the completion tool's arguments being rejected before dispatch. */
const MALFORMED_RESULT = /^Tool call "mnemon_subagent_result": /u

/**
 * How the adapter reports a valid payload followed by one more character, which is
 * the extra closing brace a model adds when the result ends in an array (#772).
 * Only the failure's first line is read, so text inside the echoed arguments
 * cannot make an unrelated malformed result look like this one.
 */
const TRAILING_JSON_CHARACTER = /\bunexpected non-whitespace character after json\b/iu

export const RESULT_RETRY_TEXT = 'The model adapter rejected the mnemon_subagent_result arguments before executing the call. Submit only the result again, using the same requestId and the required result schema. Use complete valid JSON: after the last value in result, write one closing brace for result and one more for the outer arguments object (when result ends with an array, end with ]}}, never ]} or ]}}}). Do not repeat completed writes or other work. Do not return a plain-text answer.'

export const RESULT_RETRY_TRAILING_TEXT = 'The model adapter rejected the mnemon_subagent_result arguments because of an extra trailing character after valid JSON (such as an extra closing brace). Submit only the result again, using the same requestId and the required result schema. Do not add an extra closing brace: after the last value in result, write one closing brace for result and one more for the outer arguments object (when result ends with an array, end with ]}}, never ]} or ]}}}). Do not repeat completed writes or other work. Do not return a plain-text answer.'

/** The corrective request that names the failure the adapter actually reported. */
function resultRetryText(failureMessage: string): string {
  const header = failureMessage.split(/\r?\n/u, 1)[0] ?? ''
  return TRAILING_JSON_CHARACTER.test(header) ? RESULT_RETRY_TRAILING_TEXT : RESULT_RETRY_TEXT
}

/** Refusal log cap: past this, the file restarts from the newest line. */
const RESULT_DIAGNOSTICS_LIMIT = 64 * 1024

/**
 * Where refused completion-tool arguments are recorded.
 *
 * Under the home directory on every platform: a Windows desktop build has no
 * stdout consumer, so the file is the only channel a field report can read.
 */
function resultDiagnosticsPath(): string {
  try {
    return join(homedir(), '.dsh', 'tingfeng-result-diag.log')
  } catch {
    return join(tmpdir(), 'tingfeng-result-diag.log')
  }
}

/**
 * Record one refused completion-tool submission.
 *
 * Only the failure's first line is written: the echoed arguments after it carry
 * the result the child was submitting, which may be a skill body or other
 * content that must not reach a log file. Without this line the failure is
 * indistinguishable from a child that never tried, which is what made #772
 * invisible until a field report.
 */
function noteMalformedResult(failureMessage: string, retriedBefore: boolean): void {
  try {
    const header = (failureMessage.split(/\r?\n/u, 1)[0] ?? '').slice(0, 300)
    const trailing = TRAILING_JSON_CHARACTER.test(header)
    const line = `[result-diag] ${new Date().toISOString()} trailing=${trailing} retriedBefore=${retriedBefore} header=${JSON.stringify(header)}`
    console.warn(line)
    const path = resultDiagnosticsPath()
    let existing = ''
    try {
      existing = readFileSync(path, 'utf8')
    } catch {
      existing = ''
    }
    writeFileSync(path, (existing.length > RESULT_DIAGNOSTICS_LIMIT ? '' : existing) + line + '\n', 'utf8')
  } catch {
    // Diagnostics must never fail a turn.
  }
}

export interface ContinuationHost {
  agents?: { isOwnedBy?(id: string, parent: HostAgent): boolean; get?(id: string): HostAgent | undefined }
  on(name: string, listener: (...args: never[]) => unknown): unknown
}

interface PreStepPayload {
  messages: HostUserMessage[]
  step: number
  signal: AbortSignal
}

interface RequestFinishPayload {
  turn: number
  step: number
  reason: { kind: string; failure?: { code?: string; message?: string } }
  signal: AbortSignal
}

// Distinguishes overlapping starts, as review-tools.ts does for its guard.
const startingChild = new AsyncLocalStorage<symbol>()

function hasUserText(message: HostUserMessage): boolean {
  return message.role === 'user' && message.content.some(block => block.type === 'text' && typeof block.text === 'string' && block.text.trim() !== '')
}

/**
 * DSH 0.4 reports a finished model-request attempt through
 * `agent/request-finish`, which replaced the earlier request-failure event. Only
 * an errored or aborted attempt carries the normalized adapter failure; a
 * successful finish has no failure and is left to the next handler.
 *
 * Some chat templates refuse a request without a user query: Ollama 0.33
 * serving Qwen3.x answers 500 "no user query found in messages" (#327). A
 * delegated child's only user turn is its prompt. Once tool results fill the
 * model's context window, Ollama truncates from the front and drops that
 * prompt while keeping the tool messages after it.
 *
 * Nothing changes until a server refuses a request that way. The refused step
 * then ends with a short user turn and runs again at once (the server ran no
 * inference), and each later tool continuation of the same child ends the
 * same way, since the server always keeps the last message. A route that never
 * refuses keeps its requests as they are, so a template that shows reasoning
 * only after the last user query keeps the earlier steps' reasoning.
 */
function continueAfterRefusal(agent: HostAgent): Array<() => unknown> {
  if (typeof agent.ctx?.on !== 'function') return []
  let refused = false
  let retriedResult = false
  const retried = new Set<string>()
  const turn = () => createPluginMessage(CONTINUATION_TEXT, 'instructions')
  return [
    agent.ctx.on('agent/request-finish', (async (payload: RequestFinishPayload, next: () => Promise<unknown>) => {
      const failure = payload.reason?.kind === 'error' || payload.reason?.kind === 'aborted' ? payload.reason.failure : undefined
      if (failure === undefined) return next()
      const step = `${payload.turn}:${payload.step}`
      const session = agent.session
      if (payload.signal.aborted || typeof session.append !== 'function') return next()
      // A completion tool the adapter refused before dispatch ran nothing, so one
      // corrective request costs a single step and cannot repeat a finished write.
      const failureMessage = failure.message ?? ''
      if (failure.code === 'MALFORMED_RESPONSE' && MALFORMED_RESULT.test(failureMessage)) {
        noteMalformedResult(failureMessage, retriedResult)
        if (retriedResult) return next()
        retriedResult = true
        session.append('user/message', createPluginMessage(resultRetryText(failureMessage), 'instructions'), { surfaceOp: 'append' })
        return { kind: 'retry' }
      }
      if (payload.step < 2 || retried.has(step) || !NO_USER_QUERY.test(failureMessage)) return next()
      retried.add(step)
      refused = true
      // DSH's own context-overflow recovery also changes the session here, then retries the step.
      session.append('user/message', turn(), { surfaceOp: 'append' })
      return { kind: 'retry' }
    }) as never, { prepend: true }),
    agent.ctx.on('agent/pre-step', (async (payload: PreStepPayload, next: () => Promise<HostPreStepDecision>) => {
      const decision = await next()
      if (!refused || payload.step === 1 || payload.signal.aborted || decision.kind !== 'enter') return decision
      // A handler that emptied the messages this step claimed ends the turn; keep that.
      if (payload.messages.length > 0 && decision.messages.length === 0) return decision
      if (decision.messages.some(hasUserText)) return decision
      return { ...decision, messages: [...decision.messages, turn()] }
    }) as never, { prepend: true }),
  ]
}

/**
 * Start one delegated child and attach the refusal recovery while DSH
 * publishes it, before its first step. Async context attributes concurrent
 * starts, and DSH's ownership check confirms the parent where it exists. A host
 * that does not report creation leaves the child as it was.
 */
export async function startWithContinuationTurns(host: ContinuationHost, parent: HostAgent, start: () => Promise<HostSubagentRun>): Promise<HostSubagentRun> {
  const pending = Symbol('Mnemon delegated start')
  const stops: Array<() => unknown> = []
  const listener = host.on('agent/created', (({ agent }: { agent: HostAgent }) => {
    if (startingChild.getStore() !== pending) return
    // DSH 0.3.0 removed `isOwnedBy`; `isChildOf` reads the persisted
    // `parentSession` lineage there instead.
    if (!isChildOf(host.agents, agent.id, parent)) return
    for (const stop of continueAfterRefusal(agent)) if (typeof stop === 'function') stops.push(stop)
  }) as never)
  const release = async () => { for (const stop of stops.splice(0)) await stop() }
  let run: HostSubagentRun
  try {
    run = await startingChild.run(pending, start)
  } catch (error) {
    await release()
    throw error
  } finally {
    if (typeof listener === 'function') await listener()
  }
  const active = run
  return { id: active.id, ...(active.localAgent === undefined ? {} : { localAgent: active.localAgent }), result: active.result, async dispose() {
    try { await active.dispose() } finally { await release() }
  } }
}
