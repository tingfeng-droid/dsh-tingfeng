import type { PreToolDecision } from '@deepseek-ai/dsh-tools'
import type { HostContextShape, HostSession, ToolExecution } from './dsh.ts'
import type { MnemonAgentRuntimeSource } from './runtime.ts'
import { memoryTool } from './memory-tools.ts'

/** The Host approvals service as much as this gate needs; absent on Headless profiles without it. */
interface HostApprovalService {
  effectivePolicy?(session: HostSession): unknown
  overrideOf?(session: HostSession): unknown
}

/**
 * Whether this session's effective DSH approval policy forbids prompts. When
 * an approval service exposes neither reading, the gate falls through to a
 * normal `ask`, which the Host itself turns into a denial if no channel exists.
 */
function approvalPromptsDisabled(ctx: HostContextShape, execution: ToolExecution): boolean {
  const session = execution.agent?.session
  if (session === undefined) return false
  const approval = (execution.agent?.ctx?.get?.('approval') ?? ctx.get?.('approval')) as HostApprovalService | undefined
  if (approval === undefined) return false
  if (typeof approval.effectivePolicy === 'function') return approval.effectivePolicy(session) === 'never'
  return typeof approval.overrideOf === 'function' && approval.overrideOf(session) === 'never'
}

/**
 * Ask through DSH's native approval pipeline before any model-facing memory
 * write tool runs (native calls, `mnemon_view_action`, and PTC nested calls).
 * The decision is taken after `next()`, so any earlier policy denial or ask
 * survives and the Host's own monotonic guards still run. The switch is read
 * from the live runtime config, so toggling it applies without a reload.
 */
export function registerMemoryWriteApproval(ctx: HostContextShape, runtime: MnemonAgentRuntimeSource): () => void {
  const stop = ctx.on('tools/pre-execute', (async (execution: ToolExecution, next: () => Promise<PreToolDecision>) => {
    const decision = await next()
    if (decision.kind !== 'allow' || runtime.config.confirmMemoryWrites !== true || memoryTool(execution.name ?? '')?.kind !== 'write') return decision
    execution.signal.throwIfAborted()
    if (approvalPromptsDisabled(ctx, execution)) {
      return {
        kind: 'deny',
        reason: `tool "${execution.name}" cannot write memory while confirmWrites is enabled and this session's approval policy is "never" (approval prompts are disabled)`,
      }
    }
    return {
      kind: 'ask',
      reason: 'Mnemon memory writes require confirmation.',
      displayReason: {
        en: 'Review this memory change before allowing it. Memory write confirmation is enabled.',
        zh: '请确认本次记忆修改后再允许执行。已开启记忆写入前确认。',
        'zh-CN': '请确认本次记忆修改后再允许执行。已开启记忆写入前确认。',
      },
    }
  }) as never, { prepend: true })
  if (typeof stop !== 'function') throw new Error('dsh-tingfeng write approval registration did not return a disposer')
  return stop as () => void
}
