import { useState } from 'react'

const QUICK_PROMPTS = [
  'Explain the key plan in this position',
  'What are the main tactical threats?',
  'Compare the top candidate moves',
]

export default function ContextualChat({
  mode = 'hybrid',
  fen,
  messages = [],
  isStreaming = false,
  error = null,
  providerMeta,
  apiKey = '',
  activeModel = '',
  onSend,
  onStop,
  onClear,
  onOpenSettings,
}) {
  const [draft, setDraft] = useState('')

  const needsApiKey = Boolean(providerMeta?.requiresKey && !apiKey.trim())
  const modeTitle =
    mode === 'hybrid' ? 'Hybrid Coach (Stockfish + AI)' : 'AI Coach'

  const handleSubmit = (e) => {
    e.preventDefault()
    const trimmed = draft.trim()
    if (!trimmed || isStreaming || needsApiKey) return
    setDraft('')
    onSend(trimmed)
  }

  return (
    <section
      aria-label={modeTitle}
      className="rounded-2xl border border-slate-200 bg-white shadow-sm flex flex-col overflow-hidden"
    >
      {/* Header */}
      <div className="px-4 py-3 border-b border-slate-200 bg-[#F8FAFC] flex flex-col gap-2">
        <div className="flex items-center justify-between gap-2 flex-wrap">
          <div className="flex items-center gap-2">
            <span
              className="inline-flex h-2 w-2 rounded-full bg-blue-600"
              aria-hidden="true"
            />
            <h2 className="text-xs font-bold uppercase tracking-wider text-slate-800">
              {modeTitle}
            </h2>
          </div>

          <div className="flex items-center gap-1.5">
            <span className="inline-flex items-center gap-1 rounded-full bg-blue-50 border border-blue-200 px-2.5 py-0.5 text-[11px] font-semibold text-blue-700">
              {providerMeta?.label || 'Provider'}
              {activeModel ? ` · ${activeModel}` : ''}
            </span>
            {messages.length > 0 && (
              <button
                type="button"
                onClick={() => onClear && onClear()}
                className="rounded-lg px-2 py-0.5 text-[11px] font-semibold text-slate-500 hover:text-slate-900 hover:bg-slate-200/70 transition-colors"
              >
                Clear chat
              </button>
            )}
          </div>
        </div>

        {/* Selectable FEN Context Badge */}
        <div className="flex items-center gap-1.5 text-[11px] text-slate-600 bg-white border border-slate-200 rounded-lg px-2.5 py-1 overflow-x-auto">
          <span className="font-semibold text-slate-500 shrink-0">FEN:</span>
          <code className="font-mono text-slate-700 whitespace-nowrap">{fen}</code>
        </div>
      </div>

      {/* Body / Messages */}
      <div className="p-4 space-y-3 max-h-[380px] min-h-[220px] overflow-y-auto bg-white">
        {needsApiKey ? (
          <div className="rounded-xl border border-amber-200 bg-amber-50 p-4 text-center space-y-2.5">
            <p className="text-xs font-semibold text-amber-900">
              Configure your {providerMeta?.label || 'AI'} API key to start coaching
            </p>
            <p className="text-xs text-amber-800 leading-relaxed">
              Your key stays in memory by default (BYOK) and is never stored unless you opt in.
            </p>
            <button
              type="button"
              onClick={onOpenSettings}
              className="inline-flex items-center gap-1.5 rounded-lg bg-blue-600 hover:bg-blue-700 px-3.5 py-1.5 text-xs font-semibold text-white shadow-xs transition-colors"
            >
              Open Settings
            </button>
          </div>
        ) : messages.length === 0 ? (
          <div className="py-4 space-y-3">
            <p className="text-xs text-slate-500 text-center">
              Ask about plans, tactics, or candidate moves for the current board position.
            </p>
            <div className="flex flex-wrap justify-center gap-1.5">
              {QUICK_PROMPTS.map((prompt) => (
                <button
                  key={prompt}
                  type="button"
                  disabled={isStreaming}
                  onClick={() => onSend(prompt)}
                  className="rounded-full border border-slate-200 bg-[#F8FAFC] hover:bg-blue-50 hover:border-blue-300 px-3 py-1 text-xs text-slate-700 transition-colors"
                >
                  {prompt}
                </button>
              ))}
            </div>
          </div>
        ) : (
          messages.map((msg) => {
            const isUser = msg.role === 'user'
            const validation = msg.moveValidation
            return (
              <div
                key={msg.id}
                className={`flex flex-col gap-1.5 ${isUser ? 'items-end' : 'items-start'}`}
              >
                <div
                  className={`max-w-[92%] rounded-2xl px-3.5 py-2.5 text-xs leading-relaxed whitespace-pre-wrap break-words ${
                    isUser
                      ? 'bg-blue-600 text-white rounded-br-sm'
                      : 'bg-[#F8FAFC] text-slate-800 border border-slate-200 rounded-bl-sm'
                  }`}
                >
                  {msg.content || (msg.streaming ? 'Thinking...' : '')}
                  {msg.streaming && (
                    <span
                      aria-hidden="true"
                      className="inline-block w-1.5 h-3.5 ml-1 align-middle bg-blue-600 animate-pulse rounded-xs"
                    />
                  )}
                </div>

                {/* Move Validation Badges on Assistant Messages */}
                {!isUser && validation && (
                  <div className="w-full max-w-[92%] space-y-1.5">
                    {validation.legalMoves.length > 0 && (
                      <div className="inline-flex flex-wrap items-center gap-1 rounded-lg bg-emerald-50 border border-emerald-200 px-2.5 py-1 text-[11px] font-medium text-emerald-800">
                        <span className="font-bold text-emerald-700">Legal:</span>
                        <span className="font-mono">{validation.legalMoves.join(', ')}</span>
                      </div>
                    )}

                    {validation.hasIllegal && (
                      <div
                        role="alert"
                        className="rounded-lg bg-red-50 border border-red-200 px-2.5 py-1.5 text-[11px] font-medium text-red-800"
                      >
                        <strong className="font-bold text-red-700">
                          Illegal move suggested by AI:
                        </strong>{' '}
                        <span className="font-mono">{validation.illegalMoves.join(', ')}</span>{' '}
                        — verify on the board before playing.
                      </div>
                    )}
                  </div>
                )}
              </div>
            )
          })
        )}

        {error && (
          <div
            role="alert"
            className="rounded-xl border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-800"
          >
            {error}
          </div>
        )}
      </div>

      {/* Input Form */}
      <form
        onSubmit={handleSubmit}
        className="p-3 border-t border-slate-200 bg-[#F8FAFC] flex items-center gap-2"
      >
        <label htmlFor="ai-chat-input" className="sr-only">
          Ask ChessAI Coach
        </label>
        <input
          id="ai-chat-input"
          type="text"
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          disabled={needsApiKey || isStreaming}
          placeholder={
            needsApiKey
              ? 'Configure API key in Settings first...'
              : 'Ask about this position...'
          }
          className="flex-1 rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs text-slate-900 placeholder-slate-400 focus:border-blue-600 focus:outline-none focus:ring-1 focus:ring-blue-600 disabled:bg-slate-100 disabled:text-slate-400"
        />

        {isStreaming ? (
          <button
            type="button"
            onClick={onStop}
            className="rounded-xl bg-red-600 hover:bg-red-700 px-3.5 py-2 text-xs font-semibold text-white shadow-xs transition-colors"
          >
            Stop
          </button>
        ) : (
          <button
            type="submit"
            disabled={needsApiKey || !draft.trim()}
            className="rounded-xl bg-blue-600 hover:bg-blue-700 disabled:opacity-50 px-3.5 py-2 text-xs font-semibold text-white shadow-xs transition-colors"
          >
            Send
          </button>
        )}
      </form>
    </section>
  )
}
