const EXCLUDED_MODEL_PATTERNS = [
  /tool[-_]?call/i,
  /embed(?:ding)?s?/i,
  /\btext-embedding\b/i,
  /\bwhisper\b/i,
  /(?:^|[/:_-])tts(?:$|[/:_-]|\d)/i,
  /\btext-to-speech\b/i,
  /\bdall[-_]?e\b/i,
  /\bmoderation\b/i,
  /(?:^|[/:_-])guard(?:$|[/:_-]|\d)/i,
  /\bllama-guard\b/i,
  /\bshieldgemma\b/i,
]

function extractModelId(model) {
  if (typeof model === 'string') return model.trim()
  if (model && typeof model === 'object' && typeof model.id === 'string') {
    return model.id.trim()
  }
  return ''
}

function extractModelLabel(model) {
  if (model && typeof model === 'object') {
    return String(model.label || model.name || '').trim()
  }
  return ''
}

/**
 * Return true if the model is compatible with standard text chat completions.
 * Excludes tool-calling-only models (e.g. `scaledown/toolcall:free`), embeddings,
 * whisper, tts, dall-e, moderation, and guard models.
 */
export function isCompatibleChatModel(model) {
  const id = extractModelId(model)
  if (!id) return false

  const label = extractModelLabel(model)
  for (const pattern of EXCLUDED_MODEL_PATTERNS) {
    if (pattern.test(id)) return false
    if (label && pattern.test(label)) return false
  }
  return true
}

/**
 * Filter an array of model objects or IDs to only chat-compatible models.
 */
export function filterCompatibleModels(models) {
  if (!Array.isArray(models)) return []
  return models.filter((model) => isCompatibleChatModel(model))
}
