import type { HostAgent, HostContextShape } from './dsh.ts'
import type { MnemonAgentRuntimeSource } from './runtime.ts'
import type { ResolvedConfig } from './config.ts'
import type { ComposableMemoryView } from '../core/contracts/index.ts'

export const GUIDANCE_SECTION_NAME = 'mnemon:routing'
export const RUNTIME_MEMORY_CONTEXT_NAME = 'mnemon:runtime-memory'
export const STRATEGY_SECTION_NAME = 'mnemon:strategy'
export const ROUTING_GUIDANCE = 'Use memory only when needed. Follow the current Mnemon View: use mnemon_view_route or mnemon_view_action only for offered ids. Installed tools do not imply an available Source. Never infer missing historical facts. An action offer is not authorization; a write exists only after its receipt.'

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
  if (routingEnabled) sections.push(withOrder({ name: GUIDANCE_SECTION_NAME, text: view.guidance?.routing ?? ROUTING_GUIDANCE }))
  return withoutMemoryViewContext({ ...assembly, sections })
}

/** Register once the prompt service is active; Cordis re-runs this if the service is replaced. */
export function registerGuidance(ctx: HostContextShape, config?: Pick<ResolvedConfig, 'routingGuidance'>, runtime?: Pick<MnemonAgentRuntimeSource, 'memoryParticipation'>): void {
  ctx.inject(['systemPrompt'], prompted => {
    const prompt = prompted.get('systemPrompt') as { section(value: { name: string; order: number; text: (context?: { agent?: HostAgent }) => string }): unknown }
    prompt.section({
      name: GUIDANCE_SECTION_NAME,
      order: 150,
      text: context => config?.routingGuidance === false || context?.agent !== undefined && runtime?.memoryParticipation?.(context.agent).excluded ? '' : ROUTING_GUIDANCE,
    })
  })
}
