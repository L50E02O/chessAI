import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  AI_PROVIDERS,
  clearModelCache,
  fetchProviderModels,
  streamAiChat,
} from './aiClient'

function createSseStream(chunks) {
  const encoder = new TextEncoder()
  return new ReadableStream({
    start(controller) {
      for (const chunk of chunks) {
        controller.enqueue(encoder.encode(chunk))
      }
      controller.close()
    },
  })
}

describe('aiClient', () => {
  beforeEach(() => {
    clearModelCache()
    vi.restoreAllMocks()
  })

  afterEach(() => {
    clearModelCache()
    vi.restoreAllMocks()
  })

  it('exports metadata for all 7 supported providers', () => {
    const ids = AI_PROVIDERS.map((p) => p.id)
    expect(ids).toEqual([
      'openai',
      'openai_compatible',
      'groq',
      'openrouter',
      'ollama',
      'anthropic',
      'gemini',
    ])
    for (const p of AI_PROVIDERS) {
      expect(p).toHaveProperty('label')
      expect(typeof p.requiresKey).toBe('boolean')
      expect(typeof p.requiresBaseUrl).toBe('boolean')
      expect(typeof p.defaultBaseUrl).toBe('string')
      expect(typeof p.keyPlaceholder).toBe('string')
    }
  })

  it('caches discovered models and refreshes when forceRefresh is true', async () => {
    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      json: () => Promise.resolve({ models: [{ id: 'gpt-4o-mini', label: 'GPT-4o mini' }] }),
    })
    global.fetch = fetchMock

    const first = await fetchProviderModels({
      provider: 'openai',
      apiKey: 'sk-test-12345678',
    })
    const second = await fetchProviderModels({
      provider: 'openai',
      apiKey: 'sk-test-12345678',
    })

    expect(first).toEqual([{ id: 'gpt-4o-mini', label: 'GPT-4o mini' }])
    expect(second).toEqual(first)
    expect(fetchMock).toHaveBeenCalledTimes(1)

    await fetchProviderModels({
      provider: 'openai',
      apiKey: 'sk-test-12345678',
      forceRefresh: true,
    })
    expect(fetchMock).toHaveBeenCalledTimes(2)
  })

  it('streams SSE deltas incrementally across split chunks and stops on [DONE]', async () => {
    const stream = createSseStream([
      'data: {"delta":"Play "}\n\n',
      'data: {"del',
      'ta":"Nf3"}\n\ndata: {"delta":" now."}\n\ndata: [DONE]\n\ndata: {"delta":"ignored"}\n\n',
    ])

    global.fetch = vi.fn().mockResolvedValue({
      ok: true,
      body: stream,
    })

    const deltas = []
    const result = await streamAiChat({
      provider: 'openai',
      apiKey: 'sk-test-12345678',
      model: 'gpt-4o-mini',
      messages: [{ role: 'user', content: 'Best move?' }],
      onDelta: (delta) => deltas.push(delta),
    })

    expect(deltas).toEqual(['Play ', 'Nf3', ' now.'])
    expect(result.text).toBe('Play Nf3 now.')
  })

  it('sanitizes leaked secrets in HTTP error responses', async () => {
    const secret = 'sk-super-secret-999999'
    global.fetch = vi.fn().mockResolvedValue({
      ok: false,
      status: 401,
      text: () => Promise.resolve(JSON.stringify({ error: `Invalid API key: ${secret}` })),
    })

    await expect(
      streamAiChat({
        provider: 'openai',
        apiKey: secret,
        model: 'gpt-4o',
        messages: [{ role: 'user', content: 'Hi' }],
      })
    ).rejects.toThrow(/Invalid API key: \[REDACTED\]/)
  })
})
