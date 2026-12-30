import type { Context } from '@deepseek-ai/cordis'
import { defineMemoryPlugin, defineMemoryStrategy, installMemory, defineMemoryStrategyConfiguration } from 'dsh-tingfeng/extension-sdk'
import type { MemoryStrategyDefinition } from 'dsh-tingfeng/contracts'
import { DEFAULT_THREE_TIER_VIEW_STRATEGY } from './strategy.ts'

export const name = 'dsh-tingfeng-strategy-default-three-tier'
export const inject = ['mnemonMemory']
export const memoryPlugin = defineMemoryPlugin({
  packageName: name,
  label: { en: 'Layered strategy', 'zh-CN': '分层策略' },
  description: { en: 'Resident runtime memory, on-demand documents and durable memory.', 'zh-CN': '运行时记忆常驻，档案与长期记忆按需读取。' },
  roles: ['strategy'],
  provides: [{ id: 'strategy' }, { id: 'strategy.default-three-tier' }],
  requires: ['source'],
})

export const DEFAULT_MAX_PROJECTION_CHARACTERS = 16_384

export interface Config {
  /** Upper bound on characters in the composed View projection; never exceeds the Host request budget. */
  maxProjectionCharacters?: number
}

function validatedLimit(value: unknown): number {
  const limit = value ?? DEFAULT_MAX_PROJECTION_CHARACTERS
  if (typeof limit !== 'number' || !Number.isInteger(limit) || limit < 1_024 || limit > 10_000_000) {
    throw new Error('maxProjectionCharacters must be an integer between 1024 and 10000000')
  }
  return limit
}

/** Default three-tier Strategy with its own configurable projection character cap folded in. */
export function createThreeTierStrategy(maxProjectionCharacters?: number): MemoryStrategyDefinition {
  const limit = validatedLimit(maxProjectionCharacters)
  return defineMemoryStrategy({
    ...DEFAULT_THREE_TIER_VIEW_STRATEGY,
    compose(request, sources, contributions = []) {
      const boundedRequest = {
        ...request,
        budget: { ...request.budget, maxProjectionCharacters: Math.min(request.budget.maxProjectionCharacters, limit) },
      }
      return DEFAULT_THREE_TIER_VIEW_STRATEGY.compose(boundedRequest, sources, contributions)
    },
  })
}

export const THREE_TIER_VIEW_STRATEGY = createThreeTierStrategy()

export function apply(ctx: Context, config: Config = {}): void {
  installMemory(ctx, { plugin: memoryPlugin, strategies: [createThreeTierStrategy(config.maxProjectionCharacters)] })
}

export const memoryStrategyConfiguration = defineMemoryStrategyConfiguration({
  kind: 'strategy', typeId: 'default-three-tier',
  label: { en: 'Layered strategy', 'zh-CN': '分层策略' },
  description: { en: 'Resident runtime memory, on-demand documents and durable memory.', 'zh-CN': '运行时记忆常驻，档案与长期记忆按需读取。' },
  fields: [
    {
      key: 'maxProjectionCharacters',
      label: { en: 'Maximum projection characters', 'zh-CN': '注入记忆字符上限' },
      description: {
        en: 'Caps the total characters of the injected memory projection (and still respects the Host View budget).',
        'zh-CN': '限制每次注入的记忆视图总字符数（同时不会超过宿主给定的视图预算）。',
      },
      input: 'number',
      defaultValue: DEFAULT_MAX_PROJECTION_CHARACTERS,
      minimum: 1_024,
      maximum: 10_000_000,
    },
  ],
  create: config => ({ plugin: memoryPlugin, strategies: [createThreeTierStrategy(typeof config.maxProjectionCharacters === 'number' ? config.maxProjectionCharacters : undefined)] }),
})

export { DEFAULT_THREE_TIER_VIEW_STRATEGY }
