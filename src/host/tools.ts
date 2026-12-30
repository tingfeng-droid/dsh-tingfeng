import type { MemoryRuntime } from '../core/runtime.ts'
import { memoryTool } from './memory-tools.ts'
import type { ShortIdStore } from './short-ids.ts'
import type { HostContextShape, ToolDefinition, ToolExecution } from './dsh.ts'
import type { RuntimeMemoryImportance, RuntimeMemoryTarget } from 'dsh-tingfeng-source-runtime/contracts'
import { CATEGORIES, EDGE_TYPES, SOURCES, type Category, type EdgeType, type Source } from 'dsh-tingfeng-source-memory-spaces/contracts'
import { findMnemonCommand } from 'dsh-tingfeng-source-memory-spaces/native-cli'
import { assertParticipation } from './access.ts'
import type { MemoryCapability, MemoryJsonValue } from '../core/contracts/index.ts'
import { isHandleQuery, lookupHandle } from './handle-lookup.ts'
import { completeDirectForget, runMechanicalMemoryMutation, runViewSourceAction, withShortIds } from './direct-memory.ts'
export { withShortIds } from './direct-memory.ts'
import { agentScope, type MnemonAgentRuntimeSource, type MnemonRuntimeGraph } from './runtime.ts'
import { MnemonSubagentCoordinator } from './subagent.ts'
import { memoryReadPresentation, memoryWritePresentation, namedToolPresentation } from './activity-presentation.ts'

const text = (value: unknown): Array<{ type: 'text'; text: string }> => [{
  type: 'text',
  text: typeof value === 'string' ? value : JSON.stringify(value, null, 2),
}]

function definition(value: ToolDefinition): ToolDefinition {
  return value
}

// DSH tool outputs use its supported JSON Schema subset. `type: "json"` is
// valid in the parameter DSL, but it is not a JSON Schema type.
const JSON_OBJECT_OUTPUT = { type: 'object', additionalProperties: true } as const
/** Register a deliberately small model-facing surface over Mnemon's protocol. */
function requireAgent(exec: ToolExecution) {
  if (exec.agent === undefined) throw new Error('Mnemon semantic operations require a live DSH agent')
  return exec.agent
}

import { assertAgentMemoryIncluded } from './workspace-exclusion.ts'

/**
 * The fields of a written Document the model needs to refer to it: never its body, which it just
 * wrote, nor a path under the storage root, which it could read as one in the workspace. The
 * content hash is what an archive's lineage names.
 */
const DOCUMENT_RECEIPT_FIELDS = ['id', 'title', 'description', 'status', 'revision', 'contentHash', 'sizeBytes', 'sourcePaths', 'memoryBodyIds', 'archivedAt', 'archiveSummary'] as const

/**
 * A Document write as the model reads it: the Document written and the layer's totals. The
 * snapshot of every Document, with their excerpts and paths, grows with the layer and stays on
 * the control plane the WebUI reads (#390).
 */
export function documentReceipt(value: unknown): unknown {
  const result = typeof value === 'object' && value !== null && !Array.isArray(value) ? value as Record<string, unknown> : undefined
  const snapshot = result?.snapshot
  if (result === undefined || typeof snapshot !== 'object' || snapshot === null || Array.isArray(snapshot)) return value
  const { snapshot: _snapshot, document, ...rest } = result
  const totals = snapshot as Record<string, unknown>
  const written = typeof document === 'object' && document !== null && !Array.isArray(document) ? document as Record<string, unknown> : undefined
  return {
    ...rest,
    ...(written === undefined ? {} : { document: Object.fromEntries(DOCUMENT_RECEIPT_FIELDS.filter(key => written[key] !== undefined).map(key => [key, written[key]])) }),
    documents: { active: totals.activeCount, archived: totals.archivedCount, activeBytes: totals.activeBytes, limitBytes: totals.limitBytes },
  }
}

/**
 * Named product tools are views over the same Source Route/Action protocol. Each family registers its tools in the
 * historical registry order, which puts Memory Spaces' reads before the Documents tools and its writes after
 * the runtime memory tool. DSH's prompt assembler independently orders wire schemas.
 */
export function registerTools(ctx: HostContextShape, runtimeSource: MnemonAgentRuntimeSource, coordinator: MnemonSubagentCoordinator, contributions: MemoryRuntime, initialReady?: Promise<unknown>, shortIds?: ShortIdStore, onLibraryChange?: () => void, dataDir = ''): () => void {
  const definitions: ToolDefinition[] = []
  const catalog = { tools: { register: (tool: ToolDefinition) => { definitions.push(tool) } } } as unknown as HostContextShape
  const helpers = toolHelpers(runtimeSource)
  registerMemorySpaceReadTools(catalog, helpers, coordinator, shortIds, dataDir)
  registerDocumentTools(catalog, helpers, coordinator)
  registerRuntimeTools(catalog, helpers, coordinator)
  registerMemorySpaceWriteTools(catalog, helpers, shortIds, onLibraryChange)
  const registered = new Map<string, () => unknown>()
  let active = true
  let ready = initialReady === undefined
  const reconcile = (snapshot: ReturnType<MemoryRuntime['contributionSnapshot']>) => {
    const types = new Set(snapshot.sources.map(source => source.definition.manifest.typeId))
    for (const tool of definitions) {
      const type = memoryTool(tool.name)?.sourceTypeId
      const available = type === undefined || (ready && types.has(type))
      if (!available) {
        registered.get(tool.name)?.()
        registered.delete(tool.name)
      } else if (!registered.has(tool.name)) {
        const dispose = ctx.tools.register(tool)
        if (typeof dispose !== 'function') throw new Error('dsh-tingfeng tool registration did not return a disposer: ' + tool.name)
        registered.set(tool.name, dispose as () => unknown)
      }
    }
  }
  const unsubscribe = contributions.onCommittedContributionsChanged(reconcile)
  const dispose = () => {
    if (!active) return
    active = false
    unsubscribe()
    for (const release of registered.values()) release()
    registered.clear()
  }
  try { reconcile(contributions.committedContributionSnapshot()) }
  catch (error) { dispose(); throw error }
  // The Starter loads Host before Sources. Publish its initial named families
  // together after the Loader settles, without replacing independent tools.
  void initialReady?.then(() => {
    if (!active) return
    ready = true
    reconcile(contributions.committedContributionSnapshot())
  }).catch(error => {
    if (active) console.warn('dsh-tingfeng: could not initialize Source tool families', error)
  })
  return dispose
}

/** What the handlers of every family share: the calling Agent's runtime graph and Sources, its checks, and a Source Action call. */
function toolHelpers(runtimeSource: MnemonAgentRuntimeSource) {
  const runtimeFor = (exec: ToolExecution): MnemonRuntimeGraph => {
    const agent = requireAgent(exec)
    assertAgentMemoryIncluded(runtimeSource, agent)
    return runtimeSource.forAgent(agent)
  }
  const sourceFor = (exec: ToolExecution, typeId: string) => {
    const graph = runtimeFor(exec)
    return graph.source(typeId, agentScope(requireAgent(exec), graph.config))
  }
  const requireSource = (exec: ToolExecution, typeId: string, capability: MemoryCapability): MnemonRuntimeGraph => {
    const graph = runtimeFor(exec)
    assertParticipation(graph.config, typeId, capability, 'automatic')
    if (['write', 'archive', 'link', 'forget', 'import'].includes(capability) && !runtimeSource.config.writeEnabled) throw new Error('dsh-tingfeng is configured read-only')
    return graph
  }
  const config = runtimeSource.config
  const composableTurn = (exec: ToolExecution) => {
    const agent = requireAgent(exec)
    const graph = runtimeFor(exec)
    const manager = graph.composableTurns
    const turn = manager.activeTurn(agentScope(agent, graph.config).agentId!)
    if (turn === undefined) throw new Error('Composable Memory View is not pinned to the current turn')
    return { manager, turn }
  }
  const sourceAction = async (exec: ToolExecution, typeId: string, actionId: string, input: unknown) =>
    runViewSourceAction(sourceFor(exec, typeId), actionId, input, runtimeSource.config.writeEnabled, exec.signal)
  return { runtimeFor, sourceFor, requireSource, config, composableTurn, sourceAction }
}

type ToolHelpers = ReturnType<typeof toolHelpers>

/**
 * Where `mnemon` lives and which data directory to read, taken from the same
 * resolved config every other CLI call uses.
 *
 * Read per call rather than captured at registration: a profile may switch its
 * storage root while the process stays up.
 */
function cliLookup(runtimeFor: (exec: ToolExecution) => MnemonRuntimeGraph, dataDir: string) {
  return (exec: ToolExecution) => {
    const config = runtimeFor(exec).config
    // Go through the same discovery the rest of the plugin uses. A bare 'mnemon'
    // handed straight to execFileSync only works where the CLI is on PATH — on a
    // Windows profile that keeps it under its own tools directory it is simply not
    // found, even though every other CLI path in the plugin resolves fine.
    return {
      command: findMnemonCommand({ ...(config.cliPath === undefined ? {} : { cliPath: config.cliPath }) }) ?? 'mnemon',
      dataDir,
      timeoutMs: config.timeoutMs,
      env: { MNEMON_EMBED_MODEL: config.embedding.model },
    }
  }
}

/** Memory Spaces' retained model recall tool. */
function registerMemorySpaceReadTools(ctx: HostContextShape, { requireSource, runtimeFor }: ToolHelpers, coordinator: MnemonSubagentCoordinator, shortIds: ShortIdStore | undefined, dataDir: string): void {
  const lookup = cliLookup(runtimeFor, dataDir)
  ctx.tools.register(definition({
    name: 'mnemon_recall',
    description: 'Recall bounded durable evidence from this turn\'s pinned MemorySource only when the current question needs history. The Host allows one initial query plus one LLM-chosen different-query refinement, shares one evidence envelope, validates Memory Spaces, ignores brittle semantic filters, and replays duplicate queries. Omit memoryBodyIds to search every pinned active space. It searches the memories in Memory Spaces, not project Documents, which mnemon_document_search searches; of a cold-archived Document it finds only the index memory the archive left in a space.',
    parameters: {
      type: 'object',
      properties: {
        query: { type: 'string', description: 'Focused natural-language memory query.' },
        mode: { type: 'string', enum: ['smart', 'keyword', 'basic'], description: 'smart=graph-enhanced default, keyword=token ranking, basic=SQL LIKE fallback.' },
        limit: { type: 'integer', description: 'Maximum number of results. The model path caps output at 6.' },
        memoryBodyIds: { type: 'array', items: { type: 'string' }, description: 'Optional known active Memory Space ids to narrow recall. Omit this field to search every pinned active space; do not list the catalog only to populate it. The Host rejects ids outside the pinned Source.' },
      },
      required: ['query'],
    },
    output: {
      schema: JSON_OBJECT_OUTPUT,
      render: (_args: unknown, value: unknown) => text(value),
      presentationMeta: namedToolPresentation('mnemon_recall'),
    },
    async execute(args: { query: string; mode?: 'smart' | 'keyword' | 'basic'; limit?: number; memoryBodyIds?: string[] }, exec: ToolExecution) {
      requireSource(exec, 'memory-spaces', 'recall')
      const agent = requireAgent(exec)
      // A handle is an exact reference, not a phrase: `Z015` must reach that one
      // entry instead of being scored as text. Only when the table has the handle
      // does this take effect, and a handle naming nothing falls through to the
      // normal query — a number that looks like a handle may still be a search.
      if (isHandleQuery(args.query, shortIds)) {
        const hit = lookupHandle(args.query.trim(), shortIds!, lookup(exec))
        if (hit !== undefined) {
          return { query: args.query, mode: 'handle', results: [hit] } as never
        }
      }
      return coordinator.recall(agent, args, exec.signal, { requirePinnedView: true })
    },
    presentCall: (args: { query: string }) => ({ card: 'generic', title: 'Recall Mnemon memory', kind: 'search', rawInput: args.query }),
    presentResult: () => ({ card: 'generic', title: 'Mnemon recall complete' }),
  } as never))
}

/** The two retained project Documents tools (create merged into manage). */
function registerDocumentTools(ctx: HostContextShape, { requireSource, config, sourceAction, sourceFor }: ToolHelpers, coordinator: MnemonSubagentCoordinator): void {
  ctx.tools.register(definition({
    name: 'mnemon_document_search',
    description: 'Run one focused search over project-scoped managed Documents before durable Recall. The Host admits only one Documents query per executing Agent turn; parallel calls share that slot, while child turns have independent budgets. Results contain bounded query-local evidence, not complete records. Cold archives are excluded unless a known archive reference requires them. It searches Documents only: memories in Memory Spaces are never in its results, so recall those with mnemon_recall.',
    parameters: {
      type: 'object',
      properties: {
        query: { type: 'string', description: 'Focused natural-language or keyword query. Empty lists recent documents.' },
        includeArchived: { type: 'boolean', description: 'Include cold archived originals only for explicit deep-reference inspection.' },
        limit: { type: 'integer', description: 'Maximum results, 1 through 4 for model calls.' },
      },
      required: ['query'],
    },
    output: { schema: JSON_OBJECT_OUTPUT, render: (_args: unknown, value: unknown) => text(value),
      presentationMeta: namedToolPresentation('mnemon_document_search') },
    async execute(args: { query: string; includeArchived?: boolean; limit?: number }, exec: ToolExecution) {
      const agent = requireAgent(exec)
      requireSource(exec, 'documents', 'search')
      return coordinator.documentQuery(agent, args, exec.signal)
    },
    presentCall: (args: { query: string }) => ({ card: 'generic', title: 'Search Mnemon Documents', kind: 'search', rawInput: args.query }),
    presentResult: () => ({ card: 'generic', title: 'Mnemon Documents ready' }),
  } as never))
  ctx.tools.register(definition({
    name: 'mnemon_document_manage',
    description: 'Create, update, or archive one managed project Document. Use for substantial reusable project knowledge, not user-profile preferences, routine progress, raw transcripts, or secrets. create requires title and content; update requires id; archive requires id and archives the document mechanically without delegating to another model.',
    parameters: {
      type: 'object',
      properties: {
        action: { type: 'string', enum: ['create', 'update', 'archive'], description: 'create a new Document, update an existing one, or archive one locally.' },
        id: { type: 'string', description: 'Required for update and archive.' },
        title: { type: 'string', description: 'Meaningful project-document title. Required for create.' },
        description: { type: 'string', description: 'Concise routing description.' },
        content: { type: 'string', description: 'Managed Markdown body. Required for create.' },
        sourcePaths: { type: 'array', items: { type: 'string' }, description: 'Read-only source paths relative to the workspace.' },
      },
      required: ['action'],
    },
    output: { schema: JSON_OBJECT_OUTPUT, render: (_args: unknown, value: unknown) => text(value),
      presentationMeta: namedToolPresentation('mnemon_document_manage') },
    execute: (args: { action: 'create' | 'update' | 'archive'; id?: string; title?: string; description?: string; content?: string; sourcePaths?: string[] }, exec: ToolExecution) => {
      if (!config.writeEnabled) throw new Error('dsh-tingfeng is configured read-only (writeEnabled: false)')
      const agent = requireAgent(exec)
      if (args.action === 'archive') {
        requireSource(exec, 'documents', 'archive')
        if (args.id === undefined || args.id.trim() === '') throw new Error('document id is required for archive')
        return sourceFor(exec, 'documents').mutate('archive', { id: args.id }, exec.signal).then(documentReceipt)
      }
      requireSource(exec, 'documents', 'write')
      if (args.action === 'create') {
        if (args.title === undefined || args.content === undefined) throw new Error('title and content are required for create')
        const request = { title: args.title, content: args.content, ...(args.description === undefined ? {} : { description: args.description }), ...(args.sourcePaths === undefined ? {} : { sourcePaths: args.sourcePaths }), sessionIds: [agent.id] }
        return sourceAction(exec, 'documents', 'create', request).then(documentReceipt)
      }
      if (args.id === undefined || args.id.trim() === '') throw new Error('document id is required for update')
      const request = { action: 'update' as const, id: args.id, ...(args.title === undefined ? {} : { title: args.title }), ...(args.description === undefined ? {} : { description: args.description }), ...(args.content === undefined ? {} : { content: args.content }), ...(args.sourcePaths === undefined ? {} : { sourcePaths: args.sourcePaths }), sessionIds: [agent.id] }
      return sourceAction(exec, 'documents', 'manage', request).then(documentReceipt)
    },
    presentCall: (args: { action: string; title?: string }) => ({ card: 'generic', title: `${args.action} Mnemon Document`, kind: 'edit', ...(args.title === undefined ? {} : { rawInput: args.title }) }),
    presentResult: () => ({ card: 'generic', title: 'Mnemon Document processed' }),
  } as never))
}

/** The runtime memory tool, which writes USER.md and MEMORY.md. */
function missingRuntimeText(value: unknown): boolean {
  return typeof value !== 'string' || value.trim() === ''
}

/**
 * Tell the model what a malformed `mnemon_runtime_memory` call owes: the
 * action it asked for, the missing field(s), and one line of JSON to copy.
 * A target outside memory/user is left to the controller's own target check.
 */
function assertRuntimeToolRequiredFields(args: {
  action: 'add' | 'replace' | 'remove'
  target: RuntimeMemoryTarget
  content?: string
  old_text?: string
}): void {
  if (args.target !== 'memory' && args.target !== 'user') return
  if (args.action === 'add') {
    if (missingRuntimeText(args.content)) {
      throw new Error(`content is required for action=add (example: ${JSON.stringify({ action: 'add', target: args.target, content: '...' })})`)
    }
    return
  }
  if (args.action === 'replace') {
    const missingOldText = missingRuntimeText(args.old_text)
    const missingContent = missingRuntimeText(args.content)
    if (!missingOldText && !missingContent) return
    const subject = missingOldText && missingContent ? 'old_text and content are' : missingOldText ? 'old_text is' : 'content is'
    throw new Error(`${subject} required for action=replace (example: ${JSON.stringify({ action: 'replace', target: args.target, old_text: '...', content: '...' })})`)
  }
  if (args.action === 'remove' && missingRuntimeText(args.old_text)) {
    throw new Error(`old_text is required for action=remove (example: ${JSON.stringify({ action: 'remove', target: args.target, old_text: '...' })})`)
  }
}

function registerRuntimeTools(ctx: HostContextShape, { requireSource, config, composableTurn }: ToolHelpers, coordinator: MnemonSubagentCoordinator): void {
  ctx.tools.register(definition({
    name: 'mnemon_runtime_memory',
    description: 'Maintain compact hot memory injected into future turns. Write only new reusable facts supplied or corrected by the user, or information the user explicitly asks to save. Never copy, promote, or summarize evidence returned by Documents, Recall, or Related unless the user explicitly asks to save that exact evidence; answering a read question must stay read-only. add creates one independent fact; replace corrects or consolidates one uniquely matched entry; remove is only for an explicitly withdrawn, obsolete, or wrong entry. target=user is only for who the user is; target=memory is for project/environment/decisions/lessons. Skip questions, guesses, assistant-authored claims, temporary progress, completed-work logs, raw dumps, secrets, rediscoverable facts, and skill-covered guidance. This tool exclusively writes runtime MEMORY.md and USER.md; capacity archival and compaction are automatic. Optional branches (git branch names, target=memory only) project an entry only in sessions on those branches: use them for branch-specific decisions and experiments, tag new branch-scoped entries with the git branch reported in the snapshot header, omit for cross-branch facts; on replace an empty list clears the scope, and an omitted list keeps the current scope.',
    parameters: {
      type: 'object',
      properties: {
        action: { type: 'string', enum: ['add', 'replace', 'remove'], description: 'add (requires content), replace (requires old_text and content), or remove (requires old_text) one uniquely matched entry.' },
        target: { type: 'string', enum: ['memory', 'user'], description: 'user for user identity/preferences; memory for project, environment, decisions, and lessons.' },
        content: { type: 'string', description: 'Required for action=add and action=replace. Compact non-empty entry text to store.' },
        old_text: { type: 'string', description: 'Required for action=replace and action=remove. Full content of the existing entry, or a unique substring (full-content match takes precedence within the selected target).' },
        importance: { type: 'string', enum: ['critical', 'normal', 'low'], description: 'critical for explicit must/always/never rules; low for transient facts; normal by default.' },
        branches: { type: 'array', items: { type: 'string' }, description: 'Optional git branch names restricting where a target=memory entry is injected. Omit for cross-branch facts; on replace an empty list clears the scope and an omitted list keeps it. For target=user, omit or pass []; non-empty branches are rejected.' },
        pinned: { type: 'boolean', description: 'Only when the user explicitly asks to pin or unpin this memory. true pins it so automatic capacity maintenance keeps its text and scope unchanged; false unpins it. On replace, omitted keeps the existing pin state.' },
      },
      required: ['action', 'target'],
    },
    output: { schema: JSON_OBJECT_OUTPUT, render: (_args: unknown, value: unknown) => text(value),
      presentationMeta: namedToolPresentation('mnemon_runtime_memory') },
    execute: (args: { action: 'add' | 'replace' | 'remove'; target: RuntimeMemoryTarget; content?: string; old_text?: string; importance?: RuntimeMemoryImportance; branches?: string[]; pinned?: boolean }, exec: ToolExecution) => {
      if (!config.writeEnabled) throw new Error('dsh-tingfeng is configured read-only (writeEnabled: false)')
      requireSource(exec, 'runtime', 'write')
      composableTurn(exec)
      assertRuntimeToolRequiredFields(args)
      const request = {
        action: args.action,
        target: args.target,
        ...(args.content === undefined ? {} : { content: args.content }),
        ...(args.old_text === undefined ? {} : { oldText: args.old_text }),
        ...(args.importance === undefined ? {} : { importance: args.importance }),
        ...(args.pinned === undefined ? {} : { pinned: args.pinned }),
        ...(args.branches === undefined || (args.target === 'user' && Array.isArray(args.branches) && args.branches.length === 0) ? {} : { branches: args.branches }),
      }
      return coordinator.runtime(requireAgent(exec), request, exec.signal)
    },
    presentCall: (args: { action: string; target: string }) => ({ card: 'generic', title: `${args.action} runtime ${args.target} memory`, kind: 'edit' }),
    presentResult: () => ({ card: 'generic', title: 'Runtime memory updated' }),
  } as never))
}

/** The three retained Memory Spaces write tools: mechanical Source Actions, never an LLM writer child. */
function registerMemorySpaceWriteTools(ctx: HostContextShape, { requireSource, sourceFor, config }: ToolHelpers, shortIds?: ShortIdStore, onLibraryChange?: () => void): void {
  ctx.tools.register(definition({
    name: 'mnemon_remember',
    description: 'Store one durable memory verbatim in a Memory Space (Mnemon Native default). Ordinary new hot memory belongs in mnemon_runtime_memory; use this tool for explicit long-term persistence or when the user asks to remember something in memory spaces. The text you pass is stored verbatim without a writer model rewriting or splitting it.',
    parameters: {
      type: 'object',
      properties: {
        content: { type: 'string', description: 'Exact durable memory text to store verbatim.' },
        category: { type: 'string', enum: [...CATEGORIES] },
        importance: { type: 'integer', description: 'Durable value from 1 through 5.' },
        tags: { type: 'array', items: { type: 'string' }, description: 'At most 20 concise tags.' },
        entities: { type: 'array', items: { type: 'string' }, description: 'At most 50 named entities.' },
        source: { type: 'string', enum: [...SOURCES], description: 'Defaults to agent for model-authored writeback.' },
        memoryBodyId: { type: 'string', description: 'Target Memory Space id; defaults to default. Switch an off space on from the Mnemon settings page before writing to it.' },
      },
      required: ['content'],
    },
    output: { schema: JSON_OBJECT_OUTPUT, render: (_args: unknown, value: unknown) => text(value),
      presentationMeta: namedToolPresentation('mnemon_remember') },
    async execute(args: { content: string; category?: Category; importance?: number; tags?: string[]; entities?: string[]; source?: Source; memoryBodyId?: string }, exec: ToolExecution) {
      requireSource(exec, 'memory-spaces', 'write')
      const request: Record<string, unknown> = { ...args, source: args.source ?? 'agent' }
      const result = await runMechanicalMemoryMutation(sourceFor(exec, 'memory-spaces'), 'remember', request, config.writeEnabled, exec.signal)
      return withShortIds(result, args.content, shortIds, onLibraryChange)
    },
    presentCall: () => ({ card: 'generic', title: 'Write Mnemon memory', kind: 'edit' }),
    presentResult: () => ({ card: 'generic', title: 'Mnemon memory processed' }),
  } as never))

  ctx.tools.register(definition({
    name: 'mnemon_link',
    description: 'Create a typed, bidirectional relation between two known insights in one Memory Space. Use only when its provider supports explicit links (currently Mnemon Native) and both ids were verified through mnemon_recall.',
    parameters: {
      type: 'object',
      properties: {
        sourceId: { type: 'string' },
        targetId: { type: 'string' },
        type: { type: 'string', enum: [...EDGE_TYPES] },
        weight: { type: 'number', description: 'Relationship confidence from 0 through 1.' },
        reason: { type: 'string' },
        memoryBodyId: { type: 'string', description: 'Body containing both insight ids.' },
      },
      required: ['sourceId', 'targetId'],
    },
    output: { schema: JSON_OBJECT_OUTPUT, render: (_args: unknown, value: unknown) => text(value),
      presentationMeta: namedToolPresentation('mnemon_link') },
    async execute(args: { sourceId: string; targetId: string; type?: EdgeType; weight?: number; reason?: string; memoryBodyId?: string }, exec: ToolExecution) {
      requireSource(exec, 'memory-spaces', 'link')
      return runMechanicalMemoryMutation(sourceFor(exec, 'memory-spaces'), 'link', { ...args } as Record<string, unknown>, config.writeEnabled, exec.signal)
    },
    presentCall: () => ({ card: 'generic', title: 'Link Mnemon insights', kind: 'edit' }),
    presentResult: () => ({ card: 'generic', title: 'Mnemon insights linked' }),
  } as never))

  ctx.tools.register(definition({
    name: 'mnemon_forget',
    description: 'Forget one insight by exact id (Mnemon Native soft-delete). This is a destructive semantic operation; use only when the user explicitly asks or the memory is verified obsolete or incorrect.',
    parameters: {
      type: 'object',
      properties: { id: { type: 'string' }, memoryBodyId: { type: 'string', description: 'Memory Space id containing the insight id.' } },
      required: ['id'],
    },
    output: { schema: JSON_OBJECT_OUTPUT, render: (_args: unknown, value: unknown) => text(value),
      presentationMeta: namedToolPresentation('mnemon_forget') },
    async execute(args: { id: string; memoryBodyId?: string }, exec: ToolExecution) {
      requireSource(exec, 'memory-spaces', 'forget')
      const result = await runMechanicalMemoryMutation(sourceFor(exec, 'memory-spaces'), 'forget', { ...args } as Record<string, unknown>, config.writeEnabled, exec.signal)
      return completeDirectForget(result, args.id, args.memoryBodyId, { ...(shortIds === undefined ? {} : { shortIds }), ...(onLibraryChange === undefined ? {} : { onLibraryChange }) })
    },
    presentCall: (args: { id: string }) => ({ card: 'generic', title: 'Forget Mnemon insight', kind: 'edit', rawInput: args.id }),
    presentResult: () => ({ card: 'generic', title: 'Mnemon insight forgotten' }),
  } as never))
}
