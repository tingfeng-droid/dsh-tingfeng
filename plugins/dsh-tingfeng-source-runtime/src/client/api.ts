import type { RuntimeMemoryImportance, RuntimeMemoryMutationResult, RuntimeMemorySnapshot, RuntimeMemoryTarget } from '../contracts.ts'

/** Source-owned structural page API; the default bundle may supply agent-assisted callbacks. */
export interface RuntimePageClient {
  runtimeMemory(): Promise<RuntimeMemorySnapshot>
  /** Pin or unpin one exact entry; the Host keeps pinned entries through automatic maintenance. */
  pinRuntimeMemory?(request: { target: RuntimeMemoryTarget; content: string; pinned: boolean }): Promise<RuntimeMemorySnapshot>
  mutateRuntimeMemory(request: {
    action: 'add' | 'replace' | 'remove'
    target: RuntimeMemoryTarget
    content?: string
    old_text?: string
    importance?: RuntimeMemoryImportance
    pinned?: boolean
    branches?: string[]
  }): Promise<RuntimeMemoryMutationResult>
}
