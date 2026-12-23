import type { JsonValue, RpcResult, SettingsOperation } from "./protocol.ts"

export type {
  ClientConnectionHandle,
  ClientSettingsScope,
  ClientSettingsSnapshot,
  JsonPrimitive,
  JsonValue,
  RpcError,
  RpcResult,
  SettingsOperation,
} from "./protocol.ts"

export type HostRpcHandler = (endpoint: string, payload: unknown, signal?: AbortSignal) => Promise<RpcResult<unknown>>

export interface HostConnectionHandle {
  rpc: {
    handle(channel: string, handler: HostRpcHandler): unknown
  }
}

export interface HostSettingsScope<T> {
  get(): T
}

/** Mnemon's settings namespaces over DSH profile Config, with revision-fenced writes. */
export interface HostSettingsService {
  readonly writable: boolean
  register<T>(
    namespace: string,
    schema: unknown,
    options: { base?: Partial<T>; applies: 'live' | 'restart'; validate?: (value: T) => void },
  ): HostSettingsScope<T>
  describe(options?: { redactSecrets?: boolean }): Array<{
    ns: string
    value: unknown
    base?: unknown
    user?: unknown
    revision: number
    applies: 'live' | 'restart'
  }>
  mutate(namespace: string, ops: SettingsOperation[], expectedRevision?: number): Promise<void>
  /** Observe committed namespace values; returns the unsubscribe function. */
  onUpdated(listener: (namespace: string, value: unknown) => void): () => void
}

export interface ToolExecution {
  callId?: string
  rootCallId?: string
  signal: AbortSignal
  agent?: HostAgent
  name?: string
  /** Parsed tool arguments, available on the authoritative tools/result event. */
  arguments?: unknown
  /**
   * The enclosing program execution, when this call is a nested one.
   *
   * DSH 0.2.x passed the enclosing execution's opaque token itself, so callers
   * compared it and used it as a Map key. DSH 0.3.0 passes a
   * `{ token, host }` object instead, which is a fresh value per nested call:
   * comparing or keying on the object never matches across siblings. Callers
   * read {@link ToolExecution.parentToken} instead.
   */
  parent?: symbol | { readonly token?: symbol; readonly host?: unknown }
  token?: symbol
  /** End the current model turn after an authoritative terminal tool call. */
  concludeTurn?: () => void
}

export type CommandResult = { kind: 'success'; text?: string } | { kind: 'error'; text: string }

export interface CommandInvocation {
  agent: HostAgent
  rawInput: string
  signal: AbortSignal
}

export interface CommandDefinition {
  name: string
  description: string
  input?: { hint: string }
  handler(invocation: CommandInvocation): CommandResult | Promise<CommandResult>
}

export interface CommandService {
  register(definition: CommandDefinition): unknown
}

export interface ToolDefinition {
  name: string
  description: string
  parameters: Record<string, unknown>
  output: {
    schema: Record<string, unknown>
    render: (args: Record<string, unknown>, value: never) => Array<{ type: 'text'; text: string }>
    /** Durable, JSON-safe, tool-private projection available to Host UI replay. */
    presentationMeta?: (args: unknown, value: unknown) => JsonValue
  }
  execute: (args: never, execution: ToolExecution) => Promise<unknown>
  presentCall?: (args: never) => Record<string, unknown>
  presentResult?: () => Record<string, unknown>
}

export interface HostMessageSource {
  kind: string
  plugin?: string
  form?: string
  summary?: string
}

/** Minimum shape shared by DSH content blocks, including merge-added blocks. */
export interface HostOpaqueContentBlock {
  type: string
  /** Present on text-like blocks; omitted by images and other merge-added blocks. */
  text?: string
}

export interface HostTextContentBlock extends HostOpaqueContentBlock {
  type: 'text'
  text: string
}

/** Durable image metadata, matching DSH's attachment reference. */
export interface HostImageAttachmentRef {
  attachmentId: string
  mediaType: 'image/png' | 'image/jpeg' | 'image/webp' | 'image/gif'
  bytes: number
  width: number
  height: number
  name?: string
}

export interface HostImageContentBlock extends HostOpaqueContentBlock {
  type: 'image'
  attachment: HostImageAttachmentRef
}

/** User content is open to DSH/plugin blocks while documenting first-party text and image shapes. */
export type HostUserContentBlock = HostTextContentBlock | HostImageContentBlock | HostOpaqueContentBlock

export interface HostUserMessage {
  id: string
  role: 'user'
  content: HostUserContentBlock[]
  source: HostMessageSource
}

export interface HostSessionEvent {
  type: string
  seq?: number
  time?: number
  data: Record<string, unknown>
}

/** Minimum DSH Session surface: immutable header, range snapshots and indexed reads. */
export interface HostSession {
  header?: { origin?: 'subagent' | 'side' | 'rewind'; parentSession?: string; delegationDepth?: number; cwd?: string; agentPreset?: string }
  snapshotEvents(fromSeq?: number, toSeqExclusive?: number): readonly HostSessionEvent[]
  eventAt(seq: number): HostSessionEvent | undefined
  /**
   * The request header in force: the model this Session last asked DSH for. A
   * task Agent whose inherited route follows its conversation reads it before
   * the profile-wide default, so background work runs on the model that
   * conversation uses. DSH applies a model switch on the next request.
   */
  requestHeader?(): { config?: { provider?: string; model?: string; reasoningEffort?: string } } | undefined
  /** Model-visible event sequences, in order; rewinds and compaction replace them. */
  surface: { readonly nodes: readonly number[] }
  /**
   * DSH's append, as its own request-error recoveries use it before retrying a step.
   *
   * `surfaceOp: 'append'` (the default shape) adds the new event to the visible
   * surface. `{ op: 'replace', startSeq, endSeq }` covers one visible node with
   * the new event, which is how a superseded memory snapshot stops reaching the
   * model; DSH keeps the replaced event in its append-only audit. Both shapes
   * exist on DSH 0.2.2-rc.2 (its `SurfaceOp` union); a host without `append`
   * leaves this undefined and callers skip the write rather than fail a turn.
   */
  append?(type: string, data: unknown, options?: {
    surfaceOp?: 'append' | { op: 'replace'; startSeq: number; endSeq: number }
    sourceEventSeqs?: readonly number[]
  }): unknown
}

export type HostPreStepDecision = { kind: 'reject' } | { kind: 'enter'; messages: HostUserMessage[] }

export interface HostToolExecutionInput {
  callId: string
  name: string
  arguments: unknown
  agent: HostAgent
  signal: AbortSignal
}

export interface HostAgentContext {
  /** DSH's monotonic guard also covers tools registered in this Agent's scope. */
  tools?: {
    /** Public execution pipeline, including presentation, policy and guards. */
    execute?(input: HostToolExecutionInput): Promise<{ isError: boolean }>
    /**
     * Public executor registration on DSH 0.2.2, where a plugin owned argument
     * parsing and dispatch. It marks `execute()` as taking model-call batches.
     */
    setExecutor?(executor: unknown): unknown
    /**
     * Its DSH 0.3.0 successor: the tool executor packages became root tool
     * registries that `ctx.tools` routes to (`setExecutor` is gone). It marks
     * the same batch shape of `execute()`.
     */
    setRoot?(registry: unknown): unknown
    guard?(guard: (execution: ToolExecution) => string | undefined): unknown
    /** Public presentation-agnostic lookup in the exact Agent scope. */
    get?(name: string, scope?: HostAgent): unknown
    /** Hides the tools this Agent inherits outside the filter and refuses to run them. */
    restrict?(filter: { allow?: string[]; deny?: string[] }): unknown
  }
  /** DSH's prompt registry; a section registered here applies to this Agent alone and shadows a global one of the same name. */
  systemPrompt?: {
    section?(section: { name: string; order: number; text: string }): unknown
    getSectionOrder?(name: string): number
  }
  /**
   * `options` is optional and forwarded verbatim to the host. `prepend`
   * places the listener at the head of the chain, which for a waterfall
   * means it observes the fully assembled result. Omitting it keeps the
   * previous two-argument behaviour exactly.
   */
  on(name: string, listener: (...args: never[]) => unknown, options?: { prepend?: boolean }): () => unknown
  effect(callback: () => (() => unknown) | void, label?: string): () => unknown
  get?(name: string): unknown
}

export interface HostAgent {
  id: string
  status: 'idle' | 'running'
  options?: { provider?: string; model?: string; maxTokens?: number; reasoningEffort?: string }
  session: HostSession
  ctx: HostAgentContext
  followup(message: HostUserMessage): void
  steer(message: HostUserMessage): void
  inject(message: HostUserMessage): void
}

export interface HostAgentHandle {
  agent: HostAgent
  dispose(): Promise<void>
}

export interface CreateHostAgentOptions {
  sessionId: string
  /**
   * Durable Session metadata. `origin` is DSH's coarse classification; 0.3.0
   * adds `side` and `rewind` beside `subagent`, and a top-level task Agent uses
   * `side` there so the subagent manager does not treat it as a delegation.
   */
  meta?: { cwd?: string; agentPreset?: string; origin?: 'subagent' | 'side' | 'rewind' }
  agentOptions?: { provider?: string; model?: string; maxTokens?: number; reasoningEffort?: string }
  signal?: AbortSignal
  /** DSH calls it with the unpublished Agent's context and the Agent itself. */
  setup?: (agentCtx: HostAgentContext, agent?: HostAgent) => unknown | Promise<unknown>
}

/**
 * The opaque identity of the enclosing program execution, or `undefined` for a
 * model-direct call.
 *
 * DSH 0.2.x handed the token itself in `exec.parent`; 0.3.0 hands an object that
 * carries it. Both releases identify one enclosing execution by the same value,
 * so grouping nested calls by this token works on either.
 */
export function parentTokenOf(execution: { parent?: symbol | { readonly token?: symbol } }): symbol | undefined {
  const parent = execution.parent
  if (parent === undefined) return undefined
  return typeof parent === 'symbol' ? parent : parent.token
}

/**
 * Whether `agent` is a child of `parent`, under either DSH release.
 *
 * DSH 0.2.x exposed `agents.isOwnedBy(id, parent)`, the runtime creator check.
 * DSH 0.3.0 removed it from `AgentRegistry`, so this falls back to the child
 * Session's persisted lineage: a subagent session records its direct creator as
 * `header.parentSession`, which 0.3.0's subagent manager sets through
 * `childSessionMeta()`. The fallback is what 0.3.0 can prove; it cannot tell two
 * providers apart that reuse one id, which is why `isOwnedBy` is preferred when
 * the release has it.
 */
export function isChildOf(agents: { isOwnedBy?(id: string, parent: HostAgent): boolean; get?(id: string): HostAgent | undefined } | undefined, id: string, parent: HostAgent): boolean {
  if (typeof agents?.isOwnedBy === 'function') return agents.isOwnedBy(id, parent)
  const child = agents?.get?.(id)
  const recorded = child?.session?.header?.parentSession
  return recorded !== undefined && recorded === parent.id
}

export interface HostAgentsService {
  get(id: string): HostAgent | undefined
  /**
   * Public DSH runtime ownership, independent of persisted session lineage.
   * DSH 0.2.2 exposed it; 0.3.0 removed it from `AgentRegistry`, so callers
   * treat it as optional and fall back to the persisted parent lineage.
   */
  isOwnedBy?(id: string, parent: HostAgent): boolean
  /** DSH 0.2.2-rc.2 replaced `roots()` with `list()`; either may be present. */
  roots?(): HostAgent[]
  /** Every live Agent in registration order, including subagents (0.2.2-rc.2+). */
  list?(): HostAgent[]
  /** Factory for an owned, clean top-level Agent. */
  create(options: CreateHostAgentOptions): Promise<HostAgentHandle>
}

/**
 * Live root Agents under either DSH release.
 *
 * 0.2.2-rc.1 exposed `roots()` (already filtered to owners-less Agents) and
 * 0.2.2-rc.2 replaced it with `list()` (every live Agent). Callers here only
 * need "which Agents exist", because `install` already routes subagents through
 * `installChild` by their session origin; so `list()` is a safe substitute, and
 * `roots()` stays first for the release that still has it.
 */
export function liveRootAgents(agents: HostAgentsService): HostAgent[] {
  if (typeof agents.roots === 'function') return agents.roots()
  if (typeof agents.list === 'function') return agents.list()
  return []
}

/**
 * Provider names a subagent run may pick from, on either DSH release.
 *
 * 0.2.2-rc.2 dropped `list()` and offers no replacement, only `getProvider`.
 * Every caller here looks for the same two built-ins (`fork`, `spawn`), so the
 * fallback asks for exactly those rather than guessing at the whole catalog.
 */
export const SUBAGENT_PROVIDER_CANDIDATES: readonly string[] = ['fork', 'spawn']

export function subagentProviderNames(service: HostSubagentsService): string[] {
  if (typeof service.list === 'function') return service.list()
  return SUBAGENT_PROVIDER_CANDIDATES.filter(name => service.getProvider(name) !== undefined)
}

export interface HostWorkspace {
  readonly id: string
  /** DSH ≤0.3 named the directory on the record; 0.4 moved it to the default environment. */
  readonly path?: string
  /** DSH 0.4: the environment whose main directory is this workspace's directory. */
  readonly defaultEnvironmentId?: string
  readonly title: string
  /** Sessions the workspace lists, whether or not their Agents are loaded. */
  readonly sessionIds?: readonly string[]
}

export interface HostWorkspaceRegistry {
  get(id: string): HostWorkspace | undefined
  list(): HostWorkspace[]
  /** DSH 0.4: directories live on environments; mainDirectory reads one by id. */
  readonly environments?: { mainDirectory(id: string): string } | undefined
}

/**
 * The directory a workspace's memory lives in. DSH ≤0.3 named it on the record
 * (`path`); DSH 0.4 moved it to the workspace's default environment, read through
 * the registry's `environments.mainDirectory`. Prefer the legacy field when a Host
 * still supplies it, otherwise resolve the environment; an unresolvable workspace
 * yields undefined so callers fall back rather than crash on `resolve(undefined)`.
 */
export function workspaceDirectoryPath(
  workspace: HostWorkspace | undefined,
  registry?: HostWorkspaceRegistry,
): string | undefined {
  if (workspace === undefined) return undefined
  if (typeof workspace.path === 'string' && workspace.path.trim() !== '') return workspace.path
  const environmentId = workspace.defaultEnvironmentId
  if (typeof environmentId === 'string' && environmentId !== '' && registry?.environments !== undefined) {
    try {
      const directory = registry.environments.mainDirectory(environmentId)
      if (typeof directory === 'string' && directory.trim() !== '') return directory
    } catch {
      // The environment record is gone or unreadable; treat the workspace as having no directory.
    }
  }
  return undefined
}

export interface HostSubagentResult {
  output: Array<{ type: string; text?: string; [key: string]: unknown }>
  structured?: unknown
  /** Provider-authored failure detail; in-process children leave it unset. */
  diagnostic?: string
  stopReason: string
}

export interface HostSubagentRun {
  id: string
  localAgent?: HostAgent
  result: Promise<HostSubagentResult>
  dispose(): Promise<void>
}

/**
 * What one delegated child's start request can carry about its own tools and
 * persona, per DSH release:
 * - `request`: DSH 0.2.0 leaves `toolFilter` and `persona` on the start request
 *   and applies them in the child's own scope;
 * - `publication`: DSH 0.2.1 takes neither, so this plugin applies them in the
 *   child's scope as DSH publishes it (see subagent-start.ts);
 * - `absent`: DSH 0.2.2 removed `prepareContinuable`, which is how
 *   `publication` was detected, and DSH 0.3.0 dropped the `toolFilter`/`persona`
 *   capability bits entirely — providers now declare `continuable: true` and
 *   the subagent manager composes the child itself, so neither path exists.
 *
 * `continuable` is 0.3.0's replacement marker for `prepareContinuable`; a
 * provider that sets it is exactly one whose children DSH creates in this
 * process, which is the condition `publication` was written for.
 */
export interface HostSubagentProvider {
  inheritsParentContext?: boolean
  /**
   * DSH 0.2.0's providers take `toolFilter` and `persona`; every later release
   * takes neither, nor does its start request. 0.3.0 no longer declares these
   * fields at all, so a provider that sets them is the 0.2.0 shape.
   */
  capabilities: { outputSchema: boolean; depthLimit: boolean; toolFilter?: boolean; persona?: boolean }
  /** 0.2.1–0.2.2: present on a provider whose children DSH creates in this process, such as spawn and fork. */
  prepareContinuable?: unknown
  /** 0.3.0: replaces `prepareContinuable`; a local continuable provider declares `true`. */
  continuable?: true
}

export interface HostSubagentStartRequest {
  label?: string
  prompt: Array<{ type: 'text'; text: string }>
  parent: HostAgent
  signal: AbortSignal
  agentOptions?: { provider?: string; model?: string; maxTokens?: number }
  outputSchema?: Record<string, unknown>
  maxDepth?: number
  /** The child's tools and its persona, which DSH 0.2.0 takes in the request (see subagent-start.ts). */
  toolFilter?: { allow?: string[]; deny?: string[] }
  persona?: string
}

/** One managed child; its result settles once the child is idle and released. */
export interface HostSubagentActivation {
  childId: string
  messageId?: string
  result: Promise<HostSubagentResult>
  dispose(): Promise<void>
}

export interface HostSubagentsService {
  /** DSH 0.2.2-rc.2 removed it; probe with `getProvider` instead. */
  list?(): string[]
  getProvider(name: string): HostSubagentProvider | undefined
  /** One-shot runs, on DSH 0.2.0. */
  start?(name: string, request: HostSubagentStartRequest): Promise<HostSubagentRun>
  /**
   * Managed activations, which replace `start` on DSH 0.2.1. The
   * signal covers startup only; `dispose` stops a running child. Caller
   * delivery returns the result without notifying the parent conversation.
   */
  startActivation?(spec: {
    provider: string
    label: string
    request: Omit<HostSubagentStartRequest, 'label' | 'signal'>
    signal: AbortSignal
    delivery: 'parent' | 'caller'
  }): Promise<HostSubagentActivation>
}

export interface HostLlmService {
  listProviders(): Array<{ id: string; name: string }>
  listModels(provider: string): Promise<Array<{
    id: string
    name: string
    description?: string
    /** Absent means unknown; an explicit list declares the accepted request modalities. */
    inputModalities?: readonly string[]
  }>>
}

/** What the credentials store says about one record, as this plugin reads it. */
export interface HostCredentialRecordInfo {
  configured: boolean
  kind?: 'api-key' | 'grant'
  writable: boolean
}

/**
 * The record half of DSH's credentials store. Records are addressed by
 * `"<scope>/<id>"`, presence is the whole fact, and `modifyRecord` is the only
 * write path, so a grant is replaced under the store's own cross-process lock.
 */
export interface HostCredentialsService {
  readRecord(key: string): Promise<unknown>
  describeRecord(key: string): Promise<HostCredentialRecordInfo>
  modifyRecord(key: string, mutate: (current: unknown) => Promise<unknown>): Promise<unknown>
  deleteRecord(key: string): Promise<void>
}

export interface HostContextShape {
  tools: { register(definition: ToolDefinition): unknown }
  commands: CommandService
  /** DSH's profile settings forms; only the Mnemon settings facade reads them. */
  settings: unknown
  /** Web-only transport; absent from non-Web profiles such as Headless. */
  connection?: HostConnectionHandle
  agents: HostAgentsService
  subagents: HostSubagentsService
  /** Web workbench catalog; Agent execution routes by session cwd without it. */
  workspaceRegistry?: HostWorkspaceRegistry
  /** DSH's credentials store; absent from a profile that mounts no provider. */
  credentials?: HostCredentialsService
  get(name: string): unknown
  /** Cordis owns service publication in every profile, including Headless. */
  provide(name: string, value?: unknown, check?: () => boolean): unknown
  inject(services: string[], callback: (ctx: HostContextShape) => void): unknown
  /**
   * `options` is optional and forwarded verbatim to the host. `prepend`
   * places the listener at the head of the chain, which for a waterfall
   * means it observes the fully assembled result. Omitting it keeps the
   * previous two-argument behaviour exactly.
   */
  on(name: string, listener: (...args: never[]) => unknown, options?: { prepend?: boolean }): () => unknown
  effect(callback: () => (() => unknown) | void, label?: string): () => unknown
}
