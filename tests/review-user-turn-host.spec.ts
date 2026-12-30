import { join } from 'node:path'
import { Context } from '@deepseek-ai/cordis'
import AgentRegistry from '@deepseek-ai/dsh-agent'
import AgentLoop from '@deepseek-ai/dsh-agent-loop'
import LlmRuntime, { LlmAdapter, createUserMessage, type GenerateOptions, type StreamChunk } from '@deepseek-ai/dsh-llm'
import SessionStore from '@deepseek-ai/dsh-session-store'
import { SessionId } from '@deepseek-ai/dsh-session'
import { JsonlSessionPersistence } from './helpers/dsh-plugins.ts'
import PersistedSessionDataService from '@deepseek-ai/dsh-session-data-persisted'
import SessionProjectionRegistry from '@deepseek-ai/dsh-session-projection'
import SubagentRuntime from '@deepseek-ai/dsh-subagent'
import SystemPrompt from '@deepseek-ai/dsh-system-prompt'
import { expect, it } from 'vitest'
import type { HostAgent, HostContextShape } from '../src/host/dsh.ts'
import { MnemonLifecycle } from '../src/host/lifecycle.ts'
import { CONTINUATION_TEXT } from '../src/host/continuation-turn.ts'
import { MnemonSubagentCoordinator } from '../src/host/subagent.ts'
import { registerTools } from '../src/host/tools.ts'
import { compositionFixture } from './fixtures/composition.ts'
import { loadTools, loadWorkingDirectory, requireDsh } from './helpers/installed-dsh.ts'

const fork = await import(requireDsh.resolve('@deepseek-ai/dsh-subagent-fork-in-process'))
const spawn = await import(requireDsh.resolve('@deepseek-ai/dsh-subagent-spawn-in-process'))

type Message = GenerateOptions['messages'][number]
type Reply = string | { name: string; args: Record<string, unknown> }
const text = (message: Message) => message.content.flatMap(block => block.type === 'text' ? [block.text] : []).join('')
const tokens = (message: Message) => Math.ceil(JSON.stringify(message).length / 4)
const sourceKind = (message: Message) => (message as { source?: { kind?: string } }).source?.kind
/**
 * The delegated prompt: the last user message a person, not a plugin, sent.
 *
 * DSH 0.3.0 relays a parent Agent's task as source kind `agent-message` instead
 * of `user` (same change `delegated-task-marker-host.spec.ts` records). Both
 * kinds mean "a person, relayed"; every other kind is a plugin's own turn.
 */
const PERSON_SOURCES = new Set(['user', 'agent-message'])
const promptIndex = (messages: readonly Message[]) => messages.findLastIndex(message => message.role === 'user' && PERSON_SOURCES.has(sourceKind(message) ?? ''))

interface OllamaRequest {
  session: string
  /** The last message, named by where it came from. */
  last: string
  /** Continuation turns in the request. */
  continuations: number
  /** A user text turn survived truncation, so the template renders. */
  userQuery: boolean
  promptKept: boolean
}

/**
 * Ollama 0.33 behind DSH's pi-ai route, serving a model whose chat template
 * requires a user query (issue #327). pi-ai sends the leading system message as
 * the system prompt and folds a later one into a user message. Ollama keeps the
 * system prompt and the longest suffix that fits num_ctx, always the last
 * message, and refuses a prompt without a user text turn.
 */
class StrictTemplateOllama extends LlmAdapter {
  readonly requests: OllamaRequest[] = []
  numCtx = Number.POSITIVE_INFINITY
  private calls = 0
  constructor(private readonly respond: (options: GenerateOptions) => Reply) { super() }

  override async *stream(options: GenerateOptions): AsyncIterable<StreamChunk> {
    const messages = options.messages
    const leading = messages[0]?.role === 'system' ? 1 : 0
    let start = messages.length - 1
    let size = messages.slice(0, leading).reduce((sum, message) => sum + tokens(message), 0) + tokens(messages[start]!)
    while (start > leading && size + tokens(messages[start - 1]!) <= this.numCtx) size += tokens(messages[--start]!)
    const kept = messages.slice(start)
    const userQuery = kept.some(message => (message.role === 'user' || message.role === 'system') && text(message).trim() !== '')
    const last = messages.at(-1)!
    this.requests.push({
      session: String(options.sessionId),
      last: last.role === 'user' ? sourceKind(last) ?? 'user' : last.role,
      continuations: messages.filter(message => message.role === 'user' && text(message) === CONTINUATION_TEXT).length,
      userQuery,
      promptKept: promptIndex(messages) >= start,
    })
    if (!userQuery) {
      yield { type: 'finish', reason: { kind: 'error', failure: { message: 'no user query found in messages', code: 'SERVER_ERROR', status: 500 } } }
      return
    }
    const reply = this.respond(options)
    const id = `ollama-${++this.calls}` as Extract<StreamChunk, { type: 'tool-call-delta' }>['id']
    if (typeof reply === 'string') {
      yield { type: 'block-start', index: 0, blockType: 'text' }
      yield { type: 'text-delta', index: 0, text: reply }
      yield { type: 'block-end', index: 0, block: { type: 'text', text: reply } }
    } else {
      const args = JSON.stringify(reply.args)
      yield { type: 'block-start', index: 0, blockType: 'tool-call' }
      yield { type: 'tool-call-delta', index: 0, id, name: reply.name, argumentsDelta: args }
      yield { type: 'block-end', index: 0, block: { type: 'tool-call', id, name: reply.name, arguments: args } }
    }
    yield { type: 'usage', usage: { inputTokens: 10, outputTokens: 5 } }
    yield { type: 'finish', reason: { kind: typeof reply === 'string' ? 'stop' : 'tool-calls' } }
  }
}

const decision = Array.from({ length: 24 }, (_, index) => `- Checkpoint rule ${index + 1}: the fixture project writes review checkpoints to SQLite before compaction.`).join('\n')

