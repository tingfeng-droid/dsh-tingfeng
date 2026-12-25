import type { Context } from '@deepseek-ai/cordis'
import { defineMemoryPlugin, defineMemoryViewExtension, defineMemoryStrategyConfiguration, installMemory } from 'dsh-tingfeng/extension-sdk'

// Test-only stand-in used to exercise the generic strategy-extension slot.
// The active-capture package is removed from the repository and from releases;
// this module lives only under tests/fixtures and is never packed or published.
const packageName = 'dsh-tingfeng-strategy-auto-capture'
export const name = packageName
export const inject = ['mnemonMemory']
export const memoryPlugin = defineMemoryPlugin({
  packageName,
  label: { en: 'Active capture', 'zh-CN': '主动记录' },
  description: { en: 'Test fixture for capture slot', 'zh-CN': '测试夹具' },
  roles: ['strategy-extension'],
  provides: [{ id: 'strategy.capture', exclusive: true }],
  requires: ['strategy', 'source.durable-evidence'],
})
const defaultInstruction = 'During the current conversation, consider recording at most one new durable user-supplied preference.'
export function createAutoCaptureExtension(config: { instruction?: string; sourceKeys?: string[]; actionIds?: string[] } = {}) {
  const instruction = config.instruction ?? defaultInstruction
  if (instruction.trim() === '') throw new Error('capture instruction must be non-empty')
  const slot: { instruction: string; actionIds: string[]; sourceKeys?: string[] } = {
    instruction,
    actionIds: config.actionIds ?? ['remember'],
    ...(config.sourceKeys !== undefined ? { sourceKeys: config.sourceKeys } : {}),
  }
  return defineMemoryViewExtension({ typeId: 'auto-capture', packageName, slot: 'capture',
    contribute: (_request, sources) => ({
      instruction: slot.instruction,
      actionIds: slot.actionIds,
      sourceKeys: slot.sourceKeys ?? sources.filter(source => source.role === 'durable-evidence').map(source => source.sourceInstanceKey).sort(),
    }) })
}
export function apply(ctx: Context, config: Parameters<typeof createAutoCaptureExtension>[0] = {}): void {
  installMemory(ctx, { plugin: memoryPlugin, strategyExtensions: [createAutoCaptureExtension(config)] })
}
export const memoryStrategyConfiguration = defineMemoryStrategyConfiguration({
  kind: 'strategy-extension', typeId: 'auto-capture',
  label: { en: 'Active capture', 'zh-CN': '主动记录' },
  description: { en: 'Test fixture', 'zh-CN': '测试夹具' },
  fields: [
    { key: 'instruction', input: 'textarea', defaultValue: defaultInstruction, maximum: 4000, label: { en: 'Instruction', 'zh-CN': '指引' } },
    { key: 'actionIds', input: 'string-list', defaultValue: ['remember'], label: { en: 'Actions', 'zh-CN': '操作' } },
  ],
  create: (config: Record<string, unknown>) => ({ plugin: memoryPlugin, strategyExtensions: [createAutoCaptureExtension(config as never)] }),
})
