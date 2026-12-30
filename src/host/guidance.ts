import type { HostAgent, HostContextShape } from './dsh.ts'
import type { MnemonAgentRuntimeSource } from './runtime.ts'
import type { ResolvedConfig } from './config.ts'
import type { ComposableMemoryView } from '../core/contracts/index.ts'

export const GUIDANCE_SECTION_NAME = 'mnemon:routing'
export const RUNTIME_MEMORY_CONTEXT_NAME = 'mnemon:runtime-memory'
export const STRATEGY_SECTION_NAME = 'mnemon:strategy'
export const ROUTING_GUIDANCE = 'Use memory only when needed. Use mnemon_recall for cold memories, mnemon_document_search for project Documents, and mnemon_runtime_memory for hot facts. Use mnemon_remember or mnemon_document_manage only for an intended durable write; a write exists only after its receipt. Never infer missing historical facts.'

let cliFallbackHintProvider: (() => string | undefined) | undefined

/** Set once by the plugin to surface the resolved terminal wrapper command to the model. */
export function setCliFallbackHintProvider(provider: (() => string | undefined) | undefined): void {
  cliFallbackHintProvider = provider
}

/** 1-2 line terminal wrapper hint, omitted when no usable wrapper script is installed. */
export function cliFallbackHint(): string | undefined {
  const command = cliFallbackHintProvider?.()
  if (command === undefined || command.trim() === '') return undefined
  return `For advanced memory space administration (such as merging spaces or viewing one full item by id), use the terminal wrapper command ${JSON.stringify(command)} with the mnemon CLI subcommands (e.g. "${command} show <id>"); never run mutating commands without the user's intent.`
}

function routingSectionText(routing: string | undefined, routingEnabled: boolean): string | undefined {
  if (!routingEnabled) return undefined
  const base = routing ?? ROUTING_GUIDANCE
  const hint = cliFallbackHint()
  if (base === undefined && hint === undefined) return undefined
  return base === undefined ? hint : hint === undefined ? base : `${base}\n${hint}`
}

/** A prompt section as this module rewrites it: a name and text, plus whatever else the release put there. */
export interface GuidanceSection { name: string; text: string }

/**
 * The `order` a rewritten section must carry.
 *
 * DSH 0.3.0's `AssembledSection` requires `order` (the canonical position it
 * uses to reconstruct history); 0.2.x carried no such field. A section this
 * module adds therefore borrows the order of the release's own routing slot —
 * the entry `registerGuidance` registers at 150 — and keeps an existing
 * section's order untouched.
 */
const GUIDANCE_ORDER = 150

function withOrder<T extends GuidanceSection>(section: T): T {
  return 'order' in section ? section : ({ ...section, order: GUIDANCE_ORDER } as T)
}

/** A View is an own-plugin message, never part of the shared context snapshot. */
export function withoutMemoryViewContext<T extends { contexts: Array<{ name: string; text: string }> }>(assembly: T): T {
  return { ...assembly, contexts: assembly.contexts.filter(context => context.name !== RUNTIME_MEMORY_CONTEXT_NAME) }
}

/** Inject trusted Strategy instructions after interpolation; Source text stays quoted in the Wake. */
export function applyMemoryViewGuidance<T extends { sections: GuidanceSection[]; contexts: Array<{ name: string; text: string }> }>(assembly: T, view: ComposableMemoryView | undefined, routingEnabled = true): T {
  if (view === undefined) return withoutMemoryViewContext(assembly)
  const sections = assembly.sections.filter(section => ![GUIDANCE_SECTION_NAME, STRATEGY_SECTION_NAME, 'mnemon:runtime-memory-protocol'].includes(section.name))
  if (view.guidance?.system) sections.push(withOrder({ name: STRATEGY_SECTION_NAME, text: view.guidance.system }))
  const routingText = routingSectionText(view.guidance?.routing, routingEnabled)
  if (routingText !== undefined) sections.push(withOrder({ name: GUIDANCE_SECTION_NAME, text: routingText }))
  return withoutMemoryViewContext({ ...assembly, sections })
}

/** Register once the prompt service is active; Cordis re-runs this if the service is replaced. */
export function registerGuidance(ctx: HostContextShape, config?: Pick<ResolvedConfig, 'routingGuidance'>, runtime?: Pick<MnemonAgentRuntimeSource, 'memoryParticipation'>): void {
  ctx.inject(['systemPrompt'], prompted => {
    const prompt = prompted.get('systemPrompt') as { section(value: { name: string; order: number; text: (context?: { agent?: HostAgent }) => string }): unknown }
    prompt.section({
      name: GUIDANCE_SECTION_NAME,
      order: 150,
      text: context => context?.agent !== undefined && runtime?.memoryParticipation?.(context.agent).excluded ? '' : (routingSectionText(undefined, config?.routingGuidance !== false) ?? ''),
    })
  })
}
