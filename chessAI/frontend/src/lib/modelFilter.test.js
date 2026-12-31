import { describe, expect, it } from 'vitest'
import { filterCompatibleModels, isCompatibleChatModel } from './modelFilter'

describe('modelFilter', () => {
  it('rejects tool-calling-only and non-chat models', () => {
    const incompatible = [
      'scaledown/toolcall:free',
      'acme/my-tool-call-v1',
      'acme/tool_call_only',
      'openai/text-embedding-3-small',
      'text-embedding-ada-002',
      'openai/whisper-large-v3',
      'tts-1-hd',
      'dall-e-3',
      'omni-moderation-latest',
      'meta-llama/llama-guard-3-8b',
      'google/shieldgemma-2b',
      { id: 'scaledown/toolcall:free', label: 'Scaledown Toolcall' },
      { id: '', label: 'Empty' },
      null,
    ]

    for (const model of incompatible) {
      expect(isCompatibleChatModel(model)).toBe(false)
    }
  })

  it('accepts standard chat models', () => {
    const compatible = [
      'gpt-4o-mini',
      'claude-3-5-sonnet-20241022',
      'llama-3.3-70b-versatile',
      'gemini-2.0-flash',
      'qwen/qwen-2.5-72b-instruct:free',
      { id: 'deepseek/deepseek-chat-v3-0324:free', label: 'DeepSeek V3' },
    ]

    for (const model of compatible) {
      expect(isCompatibleChatModel(model)).toBe(true)
    }
  })

  it('filters mixed lists down to chat-compatible models only', () => {
    const list = [
      { id: 'scaledown/toolcall:free', label: 'Scaledown Toolcall' },
      { id: 'gpt-4o-mini', label: 'GPT-4o mini' },
      { id: 'text-embedding-3-large', label: 'Embeddings' },
      { id: 'whisper-1', label: 'Whisper' },
      { id: 'claude-3-5-sonnet', label: 'Claude 3.5 Sonnet' },
      { id: 'llama-guard-3-8b', label: 'Llama Guard' },
    ]

    expect(filterCompatibleModels(list)).toEqual([
      { id: 'gpt-4o-mini', label: 'GPT-4o mini' },
      { id: 'claude-3-5-sonnet', label: 'Claude 3.5 Sonnet' },
    ])
    expect(filterCompatibleModels(null)).toEqual([])
  })
})
