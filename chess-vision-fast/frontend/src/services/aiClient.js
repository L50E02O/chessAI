import { API_BASE } from './api'
import { sanitizeErrorMessage } from '../lib/byokStorage'

export const AI_PROVIDERS = [
  {
    id: 'openai',
    label: 'OpenAI',
    requiresKey: true,
    requiresBaseUrl: false,
    defaultBaseUrl: 'https://api.openai.com/v1',
    keyPlaceholder: 'sk-...',
  },
  {
    id: 'openai_compatible',
    label: 'OpenAI-Compatible',
    requiresKey: false,
    requiresBaseUrl: true,
    defaultBaseUrl: 'http://localhost:1234/v1',
    keyPlaceholder: 'sk-... (optional)',
  },
  {
    id: 'groq',
    label: 'Groq',
    requiresKey: true,
    requiresBaseUrl: false,
    defaultBaseUrl: 'https://api.groq.com/openai/v1',
    keyPlaceholder: 'gsk_...',
  },
  {
    id: 'openrouter',
    label: 'OpenRouter',
    requiresKey: true,
    requiresBaseUrl: false,
    defaultBaseUrl: 'https://openrouter.ai/api/v1',
    keyPlaceholder: 'sk-or-v1-...',
  },
  {
    id: 'ollama',
    label: 'Ollama (Local)',
    requiresKey: false,
    requiresBaseUrl: true,
    defaultBaseUrl: 'http://localhost:11434',
    keyPlaceholder: 'Not required for local Ollama',
  },
  {
    id: 'anthropic',
    label: 'Anthropic (Claude)',
    requiresKey: true,
    requiresBaseUrl: false,
    defaultBaseUrl: 'https://api.anthropic.com',
    keyPlaceholder: 'sk-ant-...',
  },
  {
    id: 'gemini',
    label: 'Google Gemini',
    requiresKey: true,
    requiresBaseUrl: false,
    defaultBaseUrl: 'https://generativelanguage.googleapis.com',
    keyPlaceholder: 'AIza...',
  },
]

export function getProviderMeta(providerId) {
  return AI_PROVIDERS.find((p) => p.id === providerId) || AI_PROVIDERS[0]
}

const modelCache = new Map()

function fingerprintKey(key) {
  const str = String(key || '')
  if (!str) return 'anon'
  let hash = 5381
  for (let i = 0; i < str.length; i++) {
    hash = ((hash << 5) + hash + str.charCodeAt(i)) >>> 0
  }
  return `${str.length}:${hash.toString(16)}`
}

function getCacheKey(provider, baseUrl, apiKey) {
  return `${provider}::${String(baseUrl || '').trim()}::${fingerprintKey(apiKey)}`
}

export function clearModelCache() {
  modelCache.clear()
}

async function parseErrorResponse(response, apiKey) {
  let raw = ''
  try {
    raw = await response.text()
  } catch {
    // ignore body read errors
  }
  let message = raw
  try {
    const parsed = JSON.parse(raw)
    if (parsed && typeof parsed === 'object') {
      message = parsed.error || parsed.detail || parsed.message || raw
    }
  } catch {
    // non-JSON error body
  }
  const finalMsg = message || `AI request failed (${response.status || 'unknown'})`
  return new Error(sanitizeErrorMessage(finalMsg, apiKey))
}

/**
 * Dynamically discover available models for a provider via backend proxy,
 * with session-level in-memory caching.
 */
export async function fetchProviderModels({
  provider,
  apiKey = '',
  baseUrl = '',
  forceRefresh = false,
  signal,
}) {
  const cacheKey = getCacheKey(provider, baseUrl, apiKey)
  if (!forceRefresh && modelCache.has(cacheKey)) {
    return modelCache.get(cacheKey)
  }

  try {
    const response = await fetch(`${API_BASE}/api/ai/models`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        provider,
        api_key: apiKey || undefined,
        base_url: baseUrl || undefined,
      }),
      signal,
    })

    if (!response.ok) {
      throw await parseErrorResponse(response, apiKey)
    }

    const data = await response.json()
    const rawModels = Array.isArray(data) ? data : Array.isArray(data?.models) ? data.models : []
    const normalized = rawModels
      .map((item) => {
        if (typeof item === 'string') return { id: item, label: item }
        if (item && typeof item === 'object' && item.id) {
          return { id: item.id, label: item.label || item.name || item.id }
        }
        return null
      })
      .filter(Boolean)

    modelCache.set(cacheKey, normalized)
    return normalized
  } catch (err) {
    if (err?.name === 'AbortError') throw err
    throw new Error(sanitizeErrorMessage(err?.message || 'Failed to discover models', apiKey), {
      cause: err,
    })
  }
}

/**
 * Stream an AI chat completion from POST /api/ai/chat/stream via SSE.
 * Parses `data: {"delta":"..."}` and `data: [DONE]` incrementally.
 */
export async function streamAiChat({
  provider,
  apiKey = '',
  baseUrl = '',
  model,
  messages,
  temperature = 0.3,
  fen,
  stockfishContext,
  mode = 'hybrid',
  onDelta,
  signal,
}) {
  try {
    const response = await fetch(`${API_BASE}/api/ai/chat/stream`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Accept: 'text/event-stream',
      },
      body: JSON.stringify({
        provider,
        api_key: apiKey || undefined,
        base_url: baseUrl || undefined,
        model,
        messages,
        temperature,
        fen,
        stockfish_context: stockfishContext,
        mode,
      }),
      signal,
    })

    if (!response.ok) {
      throw await parseErrorResponse(response, apiKey)
    }

    if (!response.body || typeof response.body.getReader !== 'function') {
      const text = await response.text()
      if (text && onDelta) onDelta(text, text)
      return { text }
    }

    const reader = response.body.getReader()
    const decoder = new TextDecoder('utf-8')
    let buffer = ''
    let fullText = ''
    let done = false

    const processLine = (rawLine) => {
      const line = rawLine.trim()
      if (!line || line.startsWith(':')) return false
      if (!line.startsWith('data:')) return false

      const payload = line.slice(5).trim()
      if (payload === '[DONE]') {
        return true
      }

      try {
        const parsed = JSON.parse(payload)
        if (parsed.error) {
          throw new Error(sanitizeErrorMessage(parsed.error, apiKey))
        }
        if (typeof parsed.delta === 'string' && parsed.delta.length > 0) {
          fullText += parsed.delta
          if (onDelta) onDelta(parsed.delta, fullText)
        }
      } catch (parseErr) {
        if (parseErr instanceof SyntaxError) {
          // Ignore malformed partial SSE JSON lines
          return false
        }
        throw parseErr
      }
      return false
    }

    try {
      while (!done) {
        const { value, done: streamDone } = await reader.read()
        if (streamDone) break

        buffer += decoder.decode(value, { stream: true })
        const lines = buffer.split(/\r?\n/)
        buffer = lines.pop() || ''

        for (const line of lines) {
          if (processLine(line)) {
            done = true
            break
          }
        }
      }

      // Flush remaining buffer
      if (!done && buffer.trim()) {
        processLine(buffer)
      }
    } finally {
      try {
        reader.releaseLock()
      } catch {
        // ignore
      }
    }

    return { text: fullText }
  } catch (err) {
    if (err?.name === 'AbortError') throw err
    throw new Error(sanitizeErrorMessage(err?.message || 'AI streaming failed', apiKey), {
      cause: err,
    })
  }
}
