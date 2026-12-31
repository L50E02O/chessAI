import { describe, expect, it, vi } from 'vitest'
import { logProviderError, parseProviderError } from './providerError'

describe('parseProviderError', () => {
  const cases = [
    {
      name: '401 OpenRouter invalid key with nested JSON and user_id',
      error: {
        status: 401,
        message: JSON.stringify({
          error: {
            message: 'User not found.',
            code: 401,
            metadata: { raw: 'OPENAI_API_KEY invalid sk-or-v1-secret123456' },
            user_id: 'usr_987654321',
          },
        }),
      },
      provider: 'openrouter',
      expectedEn: /invalid.*OpenRouter/i,
      expectedEs: /no es válida.*OpenRouter/i,
    },
    {
      name: '400 tool-calling-only model error',
      error: {
        status: 400,
        message: '{"error":{"message":"Provider returned error: tools and tool_choice are required for scaledown/toolcall:free"}}',
      },
      provider: 'openrouter',
      expectedEn: /does not support standard text chat/i,
      expectedEs: /no admite chat de texto estándar/i,
    },
    {
      name: '402 insufficient credits / quota',
      error: {
        status: 402,
        message: 'Insufficient credits. Add more credits to continue.',
      },
      provider: 'openai',
      expectedEn: /quota or credits.*exhausted/i,
      expectedEs: /cuota o créditos.*agotado/i,
    },
    {
      name: '429 rate limit exceeded',
      error: {
        status: 429,
        message: 'Rate limit reached for requests per minute',
      },
      provider: 'groq',
      expectedEn: /rate limit.*Groq/i,
      expectedEs: /límite de peticiones.*Groq/i,
    },
    {
      name: '404 model not found',
      error: {
        status: 404,
        message: 'The model `foo/bar` does not exist',
      },
      provider: 'anthropic',
      expectedEn: /unavailable.*Anthropic/i,
      expectedEs: /no está disponible.*Anthropic/i,
    },
    {
      name: '503 service unavailable',
      error: {
        status: 503,
        message: 'Service Unavailable',
      },
      provider: 'gemini',
      expectedEn: /temporarily unavailable|connection failed/i,
      expectedEs: /no está disponible temporalmente|falló la conexión/i,
    },
    {
      name: 'network fetch timeout',
      error: new Error('TypeError: Failed to fetch (timeout)'),
      provider: 'ollama',
      expectedEn: /temporarily unavailable|connection failed/i,
      expectedEs: /no está disponible temporalmente|falló la conexión/i,
    },
    {
      name: 'corrupted JSON fallback',
      error: new Error('{"error":{"message":"broken json ANTHROPIC_API_KEY sk-ant-secret999"'),
      provider: 'anthropic',
      expectedEn: /^Could not get a response from the provider\.$/,
      expectedEs: /^No se pudo obtener respuesta del proveedor\.$/,
    },
  ]

  for (const tc of cases) {
    it(`maps ${tc.name} in EN and ES without leaking secrets or raw JSON`, () => {
      const enMsg = parseProviderError(tc.error, tc.provider, 'en')
      const esMsg = parseProviderError(tc.error, tc.provider, 'es')

      expect(enMsg).toMatch(tc.expectedEn)
      expect(esMsg).toMatch(tc.expectedEs)

      for (const msg of [enMsg, esMsg]) {
        expect(msg).not.toContain('{')
        expect(msg).not.toContain('}')
        expect(msg).not.toContain('OPENAI_API_KEY')
        expect(msg).not.toContain('ANTHROPIC_API_KEY')
        expect(msg).not.toContain('user_id')
        expect(msg).not.toContain('usr_987654321')
        expect(msg).not.toContain('sk-or-v1-')
        expect(msg).not.toContain('sk-ant-')
      }
    })
  }
})

describe('logProviderError', () => {
  it('redacts exact secretKey and token patterns before calling console.error', () => {
    const spy = vi.spyOn(console, 'error').mockImplementation(() => {})
    const secret = 'my-custom-secret-token-xyz'

    const logged = logProviderError(
      {
        status: 401,
        message: `Auth failed with ${secret} and sk-or-v1-abcdef123456`,
        raw: `{"detail":"Bearer eyJhbGciOiJIUzI1NiJ9.payload"}`,
      },
      secret
    )

    expect(spy).toHaveBeenCalledTimes(1)
    expect(logged).not.toContain(secret)
    expect(logged).not.toContain('sk-or-v1-abcdef123456')
    expect(logged).not.toContain('eyJhbGciOiJIUzI1NiJ9')
    expect(logged).toContain('[REDACTED]')
    spy.mockRestore()
  })
})
