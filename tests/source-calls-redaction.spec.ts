import { describe, expect, it } from 'vitest'
import { readSource, SourceReadFailure } from '../src/core/source-calls.ts'

describe('SourceReadFailure cause and allowlisted reason codes (#780)', () => {
  it('keeps the original cause and exposes only safe errno/reason codes in the diagnostic', async () => {
    const permissionError = Object.assign(new Error('EACCES: permission denied, stat "/private/secret/workspace"'), { code: 'EACCES' })
    const wrappedPermission = await readSource('source:docs', 'facts', 50, () => { throw permissionError }).catch(error => error)
    expect(wrappedPermission).toBeInstanceOf(SourceReadFailure)
    expect((wrappedPermission as SourceReadFailure).cause).toBe(permissionError)
    expect((wrappedPermission as SourceReadFailure).diagnostic).toEqual({
      code: 'source-facts-failed',
      contributionInstanceKey: 'source:docs',
      message: 'Memory Source source:docs facts() failed (EACCES)',
    })

    const syntaxError = new SyntaxError('Unexpected token } in /private/index.json')
    const wrappedSyntax = await readSource('source:docs', 'facts', 50, () => { throw syntaxError }).catch(error => error)
    expect((wrappedSyntax as SourceReadFailure).cause).toBe(syntaxError)
    expect((wrappedSyntax as SourceReadFailure).diagnostic.message).toBe('Memory Source source:docs facts() failed (invalid-json)')

    const workspaceError = Object.assign(new Error('/private/path is gone'), { code: 'workspace-unavailable' })
    const wrappedWorkspace = await readSource('source:docs', 'facts', 50, () => { throw workspaceError }).catch(error => error)
    expect((wrappedWorkspace as SourceReadFailure).reasonCode).toBe('workspace-unavailable')
    expect((wrappedWorkspace as SourceReadFailure).diagnostic.message).toBe('Memory Source source:docs facts() failed (workspace-unavailable)')

    const spoofedError = Object.assign(new Error('https://private.example?token=DO-NOT-EXPOSE'), { code: '/private/path?token=DO-NOT-EXPOSE' })
    const wrappedSpoofed = await readSource('source:docs', 'facts', 50, () => { throw spoofedError }).catch(error => error)
    expect((wrappedSpoofed as SourceReadFailure).cause).toBe(spoofedError)
    expect((wrappedSpoofed as SourceReadFailure).diagnostic.message).toBe('Memory Source source:docs facts() failed')
  })
})
