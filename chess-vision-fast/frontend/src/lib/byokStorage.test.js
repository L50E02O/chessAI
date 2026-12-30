import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import {
  clearAllKeys,
  clearProviderKey,
  hasPersistedKey,
  loadProviderKey,
  sanitizeErrorMessage,
  saveProviderKey,
} from './byokStorage'

const STORAGE_KEY = 'chessai:byok:v1'

describe('byokStorage', () => {
  beforeEach(() => {
    clearAllKeys()
    window.localStorage.clear()
  })

  afterEach(() => {
    clearAllKeys()
    window.localStorage.clear()
  })

  it('stores keys in memory only by default without writing to localStorage', () => {
    saveProviderKey('openai', 'sk-test-secret-123456')
    expect(loadProviderKey('openai')).toBe('sk-test-secret-123456')
    expect(hasPersistedKey('openai')).toBe(false)
    expect(window.localStorage.getItem(STORAGE_KEY)).toBeNull()
  })

  it('persists to localStorage only when persistWithConsent is true', () => {
    saveProviderKey('groq', 'gsk_1234567890abcdef', true)
    expect(loadProviderKey('groq')).toBe('gsk_1234567890abcdef')
    expect(hasPersistedKey('groq')).toBe(true)

    const raw = JSON.parse(window.localStorage.getItem(STORAGE_KEY))
    expect(raw.groq).toBe('gsk_1234567890abcdef')

    // Revoking consent removes from localStorage while keeping in memory
    saveProviderKey('groq', 'gsk_1234567890abcdef', false)
    expect(loadProviderKey('groq')).toBe('gsk_1234567890abcdef')
    expect(hasPersistedKey('groq')).toBe(false)
    expect(window.localStorage.getItem(STORAGE_KEY)).toBeNull()
  })

  it('clears individual and all keys from memory and localStorage', () => {
    saveProviderKey('openai', 'sk-11111111', true)
    saveProviderKey('gemini', 'AIzaSy123456789', true)

    clearProviderKey('openai')
    expect(loadProviderKey('openai')).toBe('')
    expect(hasPersistedKey('openai')).toBe(false)
    expect(loadProviderKey('gemini')).toBe('AIzaSy123456789')

    clearAllKeys()
    expect(loadProviderKey('gemini')).toBe('')
    expect(window.localStorage.getItem(STORAGE_KEY)).toBeNull()
  })

  it('redacts known API key formats and exact secret keys from error messages', () => {
    const customSecret = 'my-custom-provider-token-999'
    const raw =
      'Auth failed for sk-proj-abc1234567, gsk_xyz9876543, AIzaSyD12345678, ' +
      'sk-ant-api03-secret123, or-key98765432, and ' +
      customSecret

    const sanitized = sanitizeErrorMessage(raw, customSecret)
    expect(sanitized).not.toContain('sk-proj-abc1234567')
    expect(sanitized).not.toContain('gsk_xyz9876543')
    expect(sanitized).not.toContain('AIzaSyD12345678')
    expect(sanitized).not.toContain('sk-ant-api03-secret123')
    expect(sanitized).not.toContain('or-key98765432')
    expect(sanitized).not.toContain(customSecret)
    expect(sanitized).toContain('[REDACTED]')
  })
})
