import { sanitizeErrorMessage } from './byokStorage'
import { translate } from '../i18n/translations'

const PROVIDER_LABELS = {
  openai: 'OpenAI',
  openai_compatible: 'OpenAI-Compatible',
  groq: 'Groq',
  openrouter: 'OpenRouter',
  ollama: 'Ollama',
  anthropic: 'Anthropic (Claude)',
  gemini: 'Google Gemini',
}

function resolveProviderLabel(provider, locale) {
  if (provider && typeof provider === 'object' && provider.label) {
    return String(provider.label)
  }
  const key = String(provider || '').trim().toLowerCase()
  if (key && PROVIDER_LABELS[key]) {
    return PROVIDER_LABELS[key]
  }
  return locale === 'es' ? 'el proveedor' : 'the provider'
}

function tryParseJson(str) {
  if (typeof str !== 'string') return null
  const trimmed = str.trim()
  if (!trimmed) return null

  // Direct JSON object
  if (trimmed.startsWith('{') && trimmed.endsWith('}')) {
    try {
      return JSON.parse(trimmed)
    } catch {
      return null
    }
  }

  // Embedded JSON object inside a prefixed error message
  const firstBrace = trimmed.indexOf('{')
  const lastBrace = trimmed.lastIndexOf('}')
  if (firstBrace !== -1 && lastBrace > firstBrace) {
    try {
      return JSON.parse(trimmed.slice(firstBrace, lastBrace + 1))
    } catch {
      return null
    }
  }

  return null
}

function extractErrorDetails(error) {
  let status = null
  let code = null
  const textParts = []

  const pushText = (val) => {
    if (typeof val === 'string' && val.trim()) {
      textParts.push(val.trim())
    }
  }

  const inspectObject = (obj, depth = 0) => {
    if (!obj || typeof obj !== 'object' || depth > 4) return

    if (status == null && typeof obj.status === 'number') status = obj.status
    if (status == null && typeof obj.statusCode === 'number') status = obj.statusCode
    if (code == null && (typeof obj.code === 'number' || typeof obj.code === 'string')) {
      code = obj.code
    }

    if (typeof obj.message === 'string') {
      pushText(obj.message)
      const parsed = tryParseJson(obj.message)
      if (parsed) inspectObject(parsed, depth + 1)
    }
    if (typeof obj.detail === 'string') {
      pushText(obj.detail)
      const parsed = tryParseJson(obj.detail)
      if (parsed) inspectObject(parsed, depth + 1)
    }
    if (typeof obj.raw === 'string') {
      pushText(obj.raw)
      const parsed = tryParseJson(obj.raw)
      if (parsed) inspectObject(parsed, depth + 1)
    }
    if (typeof obj.error === 'string') {
      pushText(obj.error)
      const parsed = tryParseJson(obj.error)
      if (parsed) inspectObject(parsed, depth + 1)
    } else if (obj.error && typeof obj.error === 'object') {
      inspectObject(obj.error, depth + 1)
    }
    if (obj.metadata && typeof obj.metadata === 'object') {
      inspectObject(obj.metadata, depth + 1)
    }
    if (obj.cause && typeof obj.cause === 'object') {
      inspectObject(obj.cause, depth + 1)
    }
  }

  if (typeof error === 'string') {
    pushText(error)
    const parsed = tryParseJson(error)
    if (parsed) inspectObject(parsed, 1)
  } else if (error && typeof error === 'object') {
    inspectObject(error, 0)
  }

  const combinedText = textParts.join(' | ')

  // Fallback status detection from numeric code or status text
  if (status == null && typeof code === 'number' && code >= 400 && code < 600) {
    status = code
  }
  if (status == null) {
    const httpMatch = combinedText.match(/\b(?:status|http|error)?\s*\(?([45]\d{2})\)?\b/i)
    if (httpMatch) {
      status = Number(httpMatch[1])
    }
  }

  return { status, code, text: combinedText }
}

/**
 * Map a raw provider / HTTP / network error into a concise, localized, user-friendly
 * message. Never returns raw JSON, environment variable names, user_id, or API keys.
 */
export function parseProviderError(error, provider, locale = 'en') {
  const safeLocale = locale === 'es' ? 'es' : 'en'
  const providerLabel = resolveProviderLabel(provider, safeLocale)
  const { status, code, text } = extractErrorDetails(error)
  const codeStr = String(code ?? '').toLowerCase()

  // 1. 401 / Invalid or missing API key
  if (
    status === 401 ||
    code === 401 ||
    codeStr === 'invalid_api_key' ||
    /invalid[_\s-]?api[_\s-]?key|incorrect api key|missing api key|unauthorized|authentication failed|no auth credentials|user not found|api key not valid|invalid x-api-key/i.test(
      text
    )
  ) {
    return translate(safeLocale, 'errors.invalidApiKey', { provider: providerLabel })
  }

  // 2. 400 / Tool-calling-only model incompatibility
  const mentionsTools =
    /\btools?\b|tool[_\s-]?choice|tool[_\s-]?call|function[_\s-]?call/i.test(text)
  if ((status === 400 || code === 400 || /bad request/i.test(text)) && mentionsTools) {
    return translate(safeLocale, 'errors.incompatibleModel', { provider: providerLabel })
  }
  if (/tool[_\s-]?call/i.test(text)) {
    return translate(safeLocale, 'errors.incompatibleModel', { provider: providerLabel })
  }

  // 3. 402 / Quota or credits exhausted
  if (
    status === 402 ||
    code === 402 ||
    codeStr === 'insufficient_quota' ||
    /insufficient[_\s-]?quota|insufficient[_\s-]?credits?|credit[_\s-]?balance|payment required|quota exceeded|out of credits|more credits|billing/i.test(
      text
    )
  ) {
    return translate(safeLocale, 'errors.quotaExhausted', { provider: providerLabel })
  }

  // 4. 429 / Rate limit
  if (
    status === 429 ||
    code === 429 ||
    codeStr === 'rate_limit_exceeded' ||
    /rate[_\s-]?limit|too many requests|requests per minute/i.test(text)
  ) {
    return translate(safeLocale, 'errors.rateLimited', { provider: providerLabel })
  }

  // 5. 404 / Model not found
  if (
    status === 404 ||
    code === 404 ||
    codeStr === 'model_not_found' ||
    /model[_\s-]?not[_\s-]?found|no endpoints found|does not exist|unknown model|model .* not found|is not found/i.test(
      text
    )
  ) {
    return translate(safeLocale, 'errors.modelNotFound', { provider: providerLabel })
  }

  // 6. 5xx or network / fetch / timeout
  if (
    (typeof status === 'number' && status >= 500 && status < 600) ||
    /failed to fetch|fetch failed|network\s*error|econnrefused|enotfound|etimedout|timed?\s*out|timeout|service unavailable|bad gateway|gateway timeout|internal server error|overloaded|connection refused/i.test(
      text
    )
  ) {
    return translate(safeLocale, 'errors.providerUnavailable', { provider: providerLabel })
  }

  // 7. Generic fallback
  return translate(safeLocale, 'errors.generic', { provider: providerLabel })
}

/**
 * Log a provider error to console.error after redacting any API key or token patterns.
 */
export function logProviderError(error, secretKey = '') {
  const parts = []
  if (error && typeof error === 'object') {
    if (error.status != null) parts.push(`status=${error.status}`)
    if (error.code != null) parts.push(`code=${error.code}`)
    if (error.message) parts.push(String(error.message))
    if (error.raw && error.raw !== error.message) parts.push(String(error.raw))
  } else if (error != null) {
    parts.push(String(error))
  }
  const sanitized = sanitizeErrorMessage(parts.join(' | ') || 'Unknown provider error', secretKey)
  console.error('[ChessAI Provider Error]', sanitized)
  return sanitized
}
