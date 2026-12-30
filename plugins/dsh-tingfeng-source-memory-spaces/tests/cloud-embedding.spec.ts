import { createServer, type IncomingMessage, type ServerResponse } from 'node:http'
import { describe, expect, it } from 'vitest'
import { CloudEmbeddingClient, redactSensitiveText } from '../src/cloud-embedding.ts'
import { DEFAULT_EMBEDDING_TIMEOUT_MS, type ResolvedMnemonEmbeddingConfig } from '../src/contracts.ts'

function config(overrides: Partial<ResolvedMnemonEmbeddingConfig> = {}): ResolvedMnemonEmbeddingConfig {
  return {
    enabled: true,
    endpoint: 'http://127.0.0.1:1',
    model: 'embed-test',
    apiKey: 'sk-live-supersecret-123456',
    protocol: 'openai',
    timeoutMs: DEFAULT_EMBEDDING_TIMEOUT_MS,
    circuitCooldownMs: 60_000,
    ...overrides,
  }
}

async function server(handler: (requests: Array<{ url: string; headers: Record<string, unknown>; body: string }>, request: IncomingMessage, response: ServerResponse) => void) {
  const requests: Array<{ url: string; headers: Record<string, unknown>; body: string }> = []
  const http = createServer((request, response) => {
    const chunks: Buffer[] = []
    request.on('data', chunk => chunks.push(chunk as Buffer))
    request.on('end', () => {
      const body = Buffer.concat(chunks).toString('utf8')
      requests.push({ url: request.url ?? '', headers: request.headers, body })
      handler(requests, request as IncomingMessage, response as ServerResponse)
    })
  })
  await new Promise<void>(resolve => http.listen(0, '127.0.0.1', resolve))
  const address = http.address()
  const port = typeof address === 'object' && address !== null ? address.port : 0
  return {
    requests,
    endpoint: `http://127.0.0.1:${port}`,
    close: () => new Promise<void>(resolve => http.close(() => resolve())),
  }
}

describe('P3-3 optional cloud embeddings', () => {
  it('is inert by default, with an empty model, and never emits HTTP or vector files', async () => {
    let calls = 0
    const client = new CloudEmbeddingClient({ config: config({ enabled: false }), fetch: (async () => { calls += 1; throw new Error('must not fetch') }) as typeof fetch })
    expect(client.configured()).toBe(false)
    expect(await client.rerank('query', ['a', 'b'], item => item)).toBeUndefined()
    const unconfiguredModel = new CloudEmbeddingClient({ config: config({ model: '' }), fetch: (async () => { calls += 1; throw new Error('must not fetch') }) as typeof fetch })
    expect(unconfiguredModel.configured()).toBe(false)
    expect(await unconfiguredModel.rerank('query', ['a'], item => item)).toBeUndefined()
    expect(calls).toBe(0)
    expect(unconfiguredModel.diagnostics()).toEqual({ configured: false, circuitOpen: false })
  })

  it('reranks through an OpenAI-compatible endpoint, redacts external text, and keeps apiKey out of diagnostics', async () => {
    const handle = await server((_requests, _request, response) => {
      response.writeHead(200, { 'content-type': 'application/json' })
      response.end(JSON.stringify({ data: [
        { embedding: [1, 0] },
        { embedding: [0, 1] },
        { embedding: [1, 0] },
      ] }))
    })
    try {
      const client = new CloudEmbeddingClient({ config: config({ endpoint: handle.endpoint, apiKey: 'sk-live-supersecret-123456' }) })
      const items = ['unrelated note', 'relevant note']
      const ordered = await client.rerank('find relevant', items, item => item)
      expect(ordered).toEqual(['relevant note', 'unrelated note'])
      expect(handle.requests).toHaveLength(1)
      expect(handle.requests[0]!.headers.authorization).toBe('Bearer sk-live-supersecret-123456')
      expect(handle.requests[0]!.body).toContain('embed-test')
      expect(JSON.stringify(client.diagnostics())).not.toContain('sk-live-supersecret-123456')
    } finally {
      await handle.close()
    }
  })

  it('uses /api/embed with the documented model/input payload for an explicit ollama protocol', async () => {
    const handle = await server((_requests, request, response) => {
      if (request.url !== '/api/embed') {
        response.writeHead(404)
        response.end('not found')
        return
      }
      response.writeHead(200, { 'content-type': 'application/json' })
      response.end(JSON.stringify({ embeddings: [[1, 0], [0, 1], [1, 0]] }))
    })
    try {
      const client = new CloudEmbeddingClient({ config: config({ endpoint: handle.endpoint, protocol: 'ollama' }) })
      expect(await client.rerank('query', ['irrelevant', 'relevant'], item => item)).toEqual(['relevant', 'irrelevant'])
      expect(handle.requests).toHaveLength(1)
      expect(handle.requests[0]!.url).toBe('/api/embed')
      expect(JSON.parse(handle.requests[0]!.body)).toEqual({ model: 'embed-test', input: ['query', 'irrelevant', 'relevant'] })
      expect(client.diagnostics()).toMatchObject({ configured: true, circuitOpen: false, protocol: 'ollama' })
    } finally {
      await handle.close()
    }
  })

  it('auto-detects and remembers /api/embed for an Ollama-only endpoint', async () => {
    const handle = await server((_requests, request, response) => {
      if (request.url !== '/api/embed') {
        response.writeHead(404)
        response.end('not found')
        return
      }
      response.writeHead(200, { 'content-type': 'application/json' })
      response.end(JSON.stringify({ embeddings: [[1, 0], [0, 1], [1, 0]] }))
    })
    try {
      const client = new CloudEmbeddingClient({ config: config({ endpoint: handle.endpoint, protocol: 'auto' }) })
      expect(await client.rerank('query', ['irrelevant', 'relevant'], item => item)).toEqual(['relevant', 'irrelevant'])
      expect(await client.rerank('query', ['irrelevant', 'relevant'], item => item)).toEqual(['relevant', 'irrelevant'])
      expect(handle.requests.map(entry => entry.url)).toEqual(['/api/embed', '/api/embed'])
      expect(JSON.parse(handle.requests[0]!.body)).toEqual({ model: 'embed-test', input: ['query', 'irrelevant', 'relevant'] })
      expect(client.diagnostics()).toMatchObject({ configured: true, circuitOpen: false, protocol: 'ollama' })
    } finally {
      await handle.close()
    }
  })

  it('auto-detects and remembers /v1/embeddings for an OpenAI-compatible endpoint', async () => {
    const handle = await server((_requests, request, response) => {
      if (request.url !== '/v1/embeddings') {
        response.writeHead(404)
        response.end('not found')
        return
      }
      response.writeHead(200, { 'content-type': 'application/json' })
      response.end(JSON.stringify({ data: [{ embedding: [1, 0] }, { embedding: [0, 1] }, { embedding: [1, 0] }] }))
    })
    try {
      const client = new CloudEmbeddingClient({ config: config({ endpoint: handle.endpoint, protocol: 'auto' }) })
      expect(await client.rerank('query', ['irrelevant', 'relevant'], item => item)).toEqual(['relevant', 'irrelevant'])
      expect(handle.requests.map(entry => entry.url)).toEqual(['/api/embed', '/v1/embeddings'])
      expect(JSON.parse(handle.requests[1]!.body)).toEqual({ model: 'embed-test', input: ['query', 'irrelevant', 'relevant'] })
      expect(await client.rerank('query', ['irrelevant', 'relevant'], item => item)).toEqual(['relevant', 'irrelevant'])
      expect(handle.requests.map(entry => entry.url)).toEqual(['/api/embed', '/v1/embeddings', '/v1/embeddings'])
      expect(client.diagnostics()).toMatchObject({ configured: true, circuitOpen: false, protocol: 'openai' })
    } finally {
      await handle.close()
    }
  })

  it('redacts API keys and common token shapes before external text leaves the host', () => {
    const text = 'token=abcdef123456 use sk-live-supersecret-123456 and Bearer abc.def ghp_1234567890 and AKIAABCDEFGHIJKLMNOP plus literal my-secret-key'
    const redacted = redactSensitiveText(text, 'my-secret-key')
    expect(redacted).not.toContain('abcdef123456')
    expect(redacted).not.toContain('sk-live-supersecret-123456')
    expect(redacted).not.toContain('abc.def')
    expect(redacted).not.toContain('ghp_1234567890')
    expect(redacted).not.toContain('AKIAABCDEFGHIJKLMNOP')
    expect(redacted).not.toContain('my-secret-key')
  })

  it('fails open on HTTP errors and does not grow requests during circuit cooldown', async () => {
    let fail = true
    const handle = await server((_requests, _request, response) => {
      if (fail) {
        response.writeHead(503)
        response.end('down')
      } else {
        response.writeHead(200, { 'content-type': 'application/json' })
        response.end(JSON.stringify({ data: [{ embedding: [1, 0] }, { embedding: [1, 0] }] }))
      }
    })
    try {
      let now = 1_000
      const client = new CloudEmbeddingClient({ config: config({ endpoint: handle.endpoint, circuitCooldownMs: 5_000 }), now: () => now })
      expect(await client.rerank('q', ['a'], item => item)).toBeUndefined()
      expect(handle.requests).toHaveLength(1)
      expect(client.diagnostics()).toMatchObject({ circuitOpen: true, failure: 'http-503' })
      now += 4_000
      expect(await client.rerank('q', ['a'], item => item)).toBeUndefined()
      expect(handle.requests).toHaveLength(1)
      now += 2_000
      fail = false
      expect(await client.rerank('q', ['a'], item => item)).toEqual(['a'])
      expect(handle.requests).toHaveLength(2)
      expect(JSON.stringify(client.diagnostics())).not.toContain('sk-live-supersecret-123456')
    } finally {
      await handle.close()
    }
  })

  it('times out, fails open, and redacts the API key from diagnostics', async () => {
    const handle = await server((_requests, _request, response) => {
      setTimeout(() => {
        response.writeHead(200, { 'content-type': 'application/json' })
        response.end(JSON.stringify({ data: [{ embedding: [1] }, { embedding: [1] }] }))
      }, 200)
    })
    try {
      const client = new CloudEmbeddingClient({ config: config({ endpoint: handle.endpoint, timeoutMs: 20 }), now: () => 0 })
      expect(await client.rerank('q', ['a'], item => item)).toBeUndefined()
      expect(client.diagnostics()).toMatchObject({ circuitOpen: true, failure: 'timeout' })
      expect(JSON.stringify(client.diagnostics())).not.toContain('sk-live-supersecret-123456')
    } finally {
      await handle.close()
    }
  })

  it('fails open on dimension mismatch and malformed vectors', async () => {
    let mode: 'mismatch' | 'malformed' = 'mismatch'
    const handle = await server((_requests, _request, response) => {
      response.writeHead(200, { 'content-type': 'application/json' })
      response.end(JSON.stringify(mode === 'mismatch'
        ? { data: [{ embedding: [1, 0] }, { embedding: [1, 0, 0] }] }
        : { data: [{ embedding: [1, 0] }, { embedding: ['not-a-number'] }] }))
    })
    try {
      let now = 0
      const client = new CloudEmbeddingClient({ config: config({ endpoint: handle.endpoint, circuitCooldownMs: 10 }), now: () => now })
      expect(await client.rerank('q', ['a'], item => item)).toBeUndefined()
      expect(client.diagnostics().failure).toBe('dimension-mismatch')
      now = 20
      mode = 'malformed'
      expect(await client.rerank('q', ['a'], item => item)).toBeUndefined()
      expect(client.diagnostics().failure).toBe('invalid-response')
    } finally {
      await handle.close()
    }
  })
})
