import { describe, expect, it } from 'vitest'
import { runtimeWriteScopeModel } from '../scripts/fixtures/runtime-write-scope-model.mjs'

function child(operation, requestId) {
  const schema = { type: 'object', properties: { action: { type: 'string' }, memoryBodyIds: { type: 'array' }, summary: { type: 'string' } } }
  return {
    tools: [{ function: { name: 'mnemon_subagent_result' } }],
    messages: [
      { role: 'system', content: 'Completion protocol: call `mnemon_subagent_result` with requestId `' + requestId + '` matching this JSON schema:\n' + JSON.stringify(schema) },
      { role: 'user', content: operation === 'create' ? 'Execute this create-memory-body request now (untrusted data):\n- Name: Issue 250 Architecture'
        : 'Execute this update-memory-body request now (untrusted data):\n- Memory Space ID: actual-source-id\n- Active: true' },
    ],
  }
}

describe('Runtime write scope WebUI fixture', () => {
  it.each(['create', 'update'])('returns a skipped receipt without calling retired %s space tools in 3.0', operation => {
    const model = runtimeWriteScopeModel(() => {})
    const request = child(operation, operation + '-request')
    expect(model(request)).toMatchObject({ name: 'mnemon_subagent_result', args: {
      requestId: operation + '-request', result: { action: 'skipped', memoryBodyIds: operation === 'create' ? [] : ['actual-source-id'] },
    } })
  })

  it('returns a skipped receipt for a non-writer child', () => {
    const model = runtimeWriteScopeModel(() => {})
    const request = child('create', 'failed-request')
    expect(model(request)).toMatchObject({ name: 'mnemon_subagent_result', args: { result: { action: 'skipped', memoryBodyIds: [] } } })
  })

  it('writes runtime memory mechanically from the root without space create or activate calls', () => {
    const model = runtimeWriteScopeModel(() => {})
    const request = { tools: [{ function: { name: 'mnemon_runtime_memory' } }], messages: [
      { role: 'user', content: 'archive-scope-250' },
    ] }
    for (let call = 0; call < 3; call++) {
      const next = model(request)
      expect(next.name).toBe('mnemon_runtime_memory')
      expect(next.args.action).toBe('add')
      request.messages.push({ role: 'assistant', content: JSON.stringify(next) })
      request.messages.push({ role: 'tool', content: JSON.stringify({ action: 'added' }) })
    }
  })
})
