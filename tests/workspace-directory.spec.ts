import { describe, expect, it } from 'vitest'
import { workspaceDirectoryPath, type HostWorkspace, type HostWorkspaceRegistry } from '../src/host/dsh.ts'

/**
 * DSH 0.4 removed `path` from the host workspace record and moved the directory to
 * the workspace's default environment (`environments.mainDirectory`). The memory
 * page used to call `resolve(workspace.path)` and crashed with
 * `The "paths[0]" argument must be of type string. Received undefined`.
 * These tests pin the cross-version directory resolution that replaces this.
 */
function registry(environments?: Record<string, string>, throwing = false): HostWorkspaceRegistry {
  const workspaces: HostWorkspace[] = []
  return {
    get: id => workspaces.find(workspace => workspace.id === id),
    list: () => workspaces,
    ...(environments === undefined ? {} : {
      environments: {
        mainDirectory(id: string): string {
          if (throwing) throw new Error('EnvironmentUnknownError')
          const directory = environments[id]
          if (directory === undefined) throw new Error('EnvironmentUnknownError')
          return directory
        },
      },
    }),
  }
}

describe('workspaceDirectoryPath across DSH record shapes', () => {
  it('prefers the legacy path field when a ≤0.3 Host still supplies it', () => {
    const workspace: HostWorkspace = { id: 'w1', title: 'legacy', path: 'D:\\legacy' }
    expect(workspaceDirectoryPath(workspace, registry({ env1: 'D:\\env' }))).toBe('D:\\legacy')
  })

  it('resolves the 0.4 default environment when the record has no path', () => {
    const workspace: HostWorkspace = { id: 'w1', title: 'modern', defaultEnvironmentId: 'env1' }
    expect(workspaceDirectoryPath(workspace, registry({ env1: 'D:\\DSH-workspace\\工作区' })))
      .toBe('D:\\DSH-workspace\\工作区')
  })

  it('returns undefined for an undefined workspace', () => {
    expect(workspaceDirectoryPath(undefined, registry({ env1: 'D:\\x' }))).toBeUndefined()
  })

  it('returns undefined when neither path nor a resolvable environment exists', () => {
    const workspace: HostWorkspace = { id: 'w1', title: 'bare' }
    expect(workspaceDirectoryPath(workspace, registry())).toBeUndefined()
    expect(workspaceDirectoryPath(workspace, registry({}))).toBeUndefined()
  })

  it('returns undefined when the environment record is gone (mainDirectory throws)', () => {
    const workspace: HostWorkspace = { id: 'w1', title: 'modern', defaultEnvironmentId: 'env1' }
    expect(workspaceDirectoryPath(workspace, registry({ env1: 'D:\\x' }, true))).toBeUndefined()
  })

  it('ignores a blank legacy path and falls back to the environment', () => {
    const workspace: HostWorkspace = { id: 'w1', title: 'blank', path: '   ', defaultEnvironmentId: 'env1' }
    expect(workspaceDirectoryPath(workspace, registry({ env1: 'D:\\env' }))).toBe('D:\\env')
  })

  it('does not throw when the registry exposes no environments store', () => {
    const workspace: HostWorkspace = { id: 'w1', title: 'modern', defaultEnvironmentId: 'env1' }
    expect(workspaceDirectoryPath(workspace, registry())).toBeUndefined()
  })
})
