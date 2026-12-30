/** Public Entry rows owned by the Starter's bundle patch, in profile order. */
export const STARTER_COMPONENT_ROWS: ReadonlyArray<{ rowId: string; packageName: string }> = [
  { rowId: 'mnemon-source-runtime', packageName: 'dsh-tingfeng-source-runtime' },
  { rowId: 'mnemon-source-documents', packageName: 'dsh-tingfeng-source-documents' },
  { rowId: 'mnemon-source-memory-spaces', packageName: 'dsh-tingfeng-source-memory-spaces' },
  { rowId: 'mnemon-skills', packageName: 'dsh-tingfeng-source-skills' },
  { rowId: 'mnemon-strategy-default-three-tier', packageName: 'dsh-tingfeng-strategy-default-three-tier' },
]

/** Shipped strategy-extension enhancement packages. None ship in 3.0. */
export const STARTER_ENHANCEMENT_PACKAGES: readonly string[] = []

/** Shipped components that register their own Cordis Entry through their bundle patch. */
export const STARTER_SELF_REGISTERING_PACKAGES: readonly string[] = []
