const STORAGE_KEY = 'chessai:byok:v1'

const memoryKeys = new Map()

function getStorage() {
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      return window.localStorage
    }
    if (typeof globalThis !== 'undefined' && globalThis.localStorage) {
      return globalThis.localStorage
    }
  } catch {
    // localStorage unavailable or blocked
  }
  return null
}

function readPersistedMap() {
  const storage = getStorage()
  if (!storage) return {}
  try {
    const raw = storage.getItem(STORAGE_KEY)
    if (!raw) return {}
    const parsed = JSON.parse(raw)
    return parsed && typeof parsed === 'object' ? parsed : {}
  } catch {
    return {}
  }
}

function writePersistedMap(mapObj) {
  const storage = getStorage()
  if (!storage) return
  try {
    if (Object.keys(mapObj).length === 0) {
      storage.removeItem(STORAGE_KEY)
    } else {
      storage.setItem(STORAGE_KEY, JSON.stringify(mapObj))
    }
  } catch {
    // ignore quota or storage errors
  }
}

/**
 * Save a provider API key.
 * Memory-only by default; only persists to localStorage when persistWithConsent === true.
 */
export function saveProviderKey(provider, key, persistWithConsent = false) {
  if (!provider) return
  const trimmed = String(key ?? '').trim()
  if (!trimmed) {
    clearProviderKey(provider)
    return
  }

  memoryKeys.set(provider, trimmed)

  const persisted = readPersistedMap()
  if (persistWithConsent === true) {
    persisted[provider] = trimmed
    writePersistedMap(persisted)
  } else if (provider in persisted) {
    delete persisted[provider]
    writePersistedMap(persisted)
  }
}

/** Load a provider API key from memory (or persisted localStorage if present). */
export function loadProviderKey(provider) {
  if (!provider) return ''
  if (memoryKeys.has(provider)) {
    return memoryKeys.get(provider)
  }
  const persisted = readPersistedMap()
  if (persisted[provider]) {
    memoryKeys.set(provider, persisted[provider])
    return persisted[provider]
  }
  return ''
}

/** Clear a single provider's API key from both memory and localStorage. */
export function clearProviderKey(provider) {
  if (!provider) return
  memoryKeys.delete(provider)
  const persisted = readPersistedMap()
  if (provider in persisted) {
    delete persisted[provider]
    writePersistedMap(persisted)
  }
}

/** Clear all provider API keys from both memory and localStorage. */
export function clearAllKeys() {
  memoryKeys.clear()
  const storage = getStorage()
  if (storage) {
    try {
      storage.removeItem(STORAGE_KEY)
    } catch {
      // ignore
    }
  }
}

/** Check whether a provider's key is currently persisted in localStorage. */
export function hasPersistedKey(provider) {
  if (!provider) return false
  const persisted = readPersistedMap()
  return Boolean(persisted[provider])
}

const SECRET_PATTERNS = [
  /sk-ant-[A-Za-z0-9_-]{6,}/g,
  /sk-or-v1-[A-Za-z0-9_-]{6,}/g,
  /sk-proj-[A-Za-z0-9_-]{6,}/g,
  /sk-[A-Za-z0-9_-]{6,}/g,
  /gsk_[A-Za-z0-9_-]{6,}/g,
  /AIza[A-Za-z0-9_-]{6,}/g,
  /\bor-[A-Za-z0-9_-]{6,}/g,
  /(Bearer\s+)[A-Za-z0-9._-]{10,}/gi,
]

/**
 * Redact known API key formats and any exact `secretKey` from error messages.
 */
export function sanitizeErrorMessage(message, secretKey = '') {
  let result = String(message ?? '')
  if (!result) return ''

  const secret = String(secretKey ?? '').trim()
  if (secret) {
    result = result.split(secret).join('[REDACTED]')
  }

  for (const pattern of SECRET_PATTERNS) {
    result = result.replace(pattern, (match, prefix) => {
      if (prefix && /^Bearer\s+$/i.test(prefix)) {
        return `${prefix}[REDACTED]`
      }
      return '[REDACTED]'
    })
  }

  return result
}
