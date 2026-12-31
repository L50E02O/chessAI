import { useState } from 'react'
import { useI18n } from '../i18n/I18nContext'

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
  const { t } = useI18n()
  const [draft, setDraft] = useState('')

  const needsApiKey = Boolean(providerMeta?.requiresKey && !apiKey.trim())
  const modeTitle =
    mode === 'hybrid' ? t('chat.hybridTitle') : t('chat.title')

  const quickPrompts = [
    t('chat.quickPrompt1'),
    t('chat.quickPrompt2'),
    t('chat.quickPrompt3'),
  ]

  // Never render an empty assistant bubble when a request fails
  const visibleMessages = messages.filter(
    (msg) =>
      msg.role !== 'assistant' ||
      String(msg.content || '').trim().length > 0 ||
      Boolean(msg.streaming && isStreaming)
  )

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
      className="rounded-2xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 shadow-sm flex flex-col overflow-hidden"
    >
      {/* Header */}
      <div className="px-4 py-3 border-b border-slate-200 dark:border-slate-700 bg-[#F8FAFC] dark:bg-slate-900/60 flex flex-col gap-2">
        <div className="flex items-center justify-between gap-2 flex-wrap">
          <div className="flex items-center gap-2">
            <span
              className="inline-flex h-2 w-2 rounded-full bg-blue-600 dark:bg-blue-400"
              aria-hidden="true"
            />
            <h2 className="text-xs font-bold uppercase tracking-wider text-slate-800 dark:text-slate-100">
              {modeTitle}
            </h2>
          </div>

          <div className="flex items-center gap-1.5">
            <span className="inline-flex items-center gap-1 rounded-full bg-blue-50 dark:bg-blue-950/60 border border-blue-200 dark:border-blue-800 px-2.5 py-0.5 text-[11px] font-semibold text-blue-700 dark:text-blue-300">
              {providerMeta?.label || t('settings.provider')}
              {activeModel ? ` · ${activeModel}` : ''}
            </span>
            {visibleMessages.length > 0 && (
              <button
                type="button"
                onClick={() => onClear && onClear()}
                className="rounded-lg px-2 py-0.5 text-[11px] font-semibold text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white hover:bg-slate-200/70 dark:hover:bg-slate-700 transition-colors"
              >
                {t('buttons.clearChat')}
              </button>
            )}
          </div>
        </div>

        {/* Selectable FEN Context Badge */}
        <div className="flex items-center gap-1.5 text-[11px] text-slate-600 dark:text-slate-300 bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg px-2.5 py-1 overflow-x-auto">
          <span className="font-semibold text-slate-500 dark:text-slate-400 shrink-0">
            {t('panels.fenLabel')}:
          </span>
          <code className="font-mono text-slate-700 dark:text-slate-200 whitespace-nowrap">
            {fen}
          </code>
        </div>
      </div>

      {/* Body / Messages */}
      <div className="p-4 space-y-3 max-h-[380px] min-h-[220px] overflow-y-auto bg-white dark:bg-slate-800">
        {needsApiKey ? (
          <div className="rounded-xl border border-amber-200 dark:border-amber-700/70 bg-amber-50 dark:bg-amber-950/50 p-4 text-center space-y-2.5">
            <p className="text-xs font-semibold text-amber-900 dark:text-amber-100">
              {t('chat.configurePrompt', { provider: providerMeta?.label || 'AI' })}
            </p>
            <p className="text-xs text-amber-800 dark:text-amber-200/90 leading-relaxed">
              {t('chat.configureDesc')}
            </p>
            <button
              type="button"
              onClick={onOpenSettings}
              className="inline-flex items-center gap-1.5 rounded-lg bg-blue-600 hover:bg-blue-700 px-3.5 py-1.5 text-xs font-semibold text-white shadow-xs transition-colors"
            >
              {t('chat.openSettings')}
            </button>
          </div>
        ) : visibleMessages.length === 0 ? (
          <div className="py-4 space-y-3">
            <p className="text-xs text-slate-500 dark:text-slate-400 text-center">
              {t('chat.empty')}
            </p>
            <div className="flex flex-wrap justify-center gap-1.5">
              {quickPrompts.map((prompt) => (
                <button
                  key={prompt}
                  type="button"
                  disabled={isStreaming}
                  onClick={() => onSend(prompt)}
                  className="rounded-full border border-slate-200 dark:border-slate-600 bg-[#F8FAFC] dark:bg-slate-900 hover:bg-blue-50 dark:hover:bg-slate-700 hover:border-blue-300 dark:hover:border-blue-500 px-3 py-1 text-xs text-slate-700 dark:text-slate-200 transition-colors"
                >
                  {prompt}
                </button>
              ))}
            </div>
          </div>
        ) : (
          visibleMessages.map((msg) => {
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
                      : 'bg-[#F8FAFC] dark:bg-slate-900 text-slate-800 dark:text-slate-100 border border-slate-200 dark:border-slate-700 rounded-bl-sm'
                  }`}
                >
                  {msg.content || (msg.streaming ? t('chat.thinking') : '')}
                  {msg.streaming && (
                    <span
                      aria-hidden="true"
                      className="inline-block w-1.5 h-3.5 ml-1 align-middle bg-blue-600 dark:bg-blue-400 animate-pulse rounded-xs"
                    />
                  )}
                </div>

                {/* Move Validation Badges on Assistant Messages */}
                {!isUser && validation && (
                  <div className="w-full max-w-[92%] space-y-1.5">
                    {validation.legalMoves.length > 0 && (
                      <div className="inline-flex flex-wrap items-center gap-1 rounded-lg bg-emerald-50 dark:bg-emerald-950/60 border border-emerald-200 dark:border-emerald-700/70 px-2.5 py-1 text-[11px] font-medium text-emerald-800 dark:text-emerald-200">
                        <span className="font-bold text-emerald-700 dark:text-emerald-300">
                          {t('chat.legal')}
                        </span>
                        <span className="font-mono">{validation.legalMoves.join(', ')}</span>
                      </div>
                    )}

                    {validation.hasIllegal && (
                      <div
                        role="alert"
                        className="rounded-lg bg-red-50 dark:bg-red-950/60 border border-red-200 dark:border-red-800 px-2.5 py-1.5 text-[11px] font-medium text-red-800 dark:text-red-200"
                      >
                        <strong className="font-bold text-red-700 dark:text-red-300">
                          {t('chat.illegalWarning')}
                        </strong>{' '}
                        <span className="font-mono">{validation.illegalMoves.join(', ')}</span>{' '}
                        {t('chat.verifyBeforePlaying')}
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
            className="rounded-xl border border-red-200 dark:border-red-800 bg-red-50 dark:bg-red-950/60 px-3 py-2 text-xs text-red-800 dark:text-red-200"
          >
            {error}
          </div>
        )}
      </div>

      {/* Input Form */}
      <form
        onSubmit={handleSubmit}
        className="p-3 border-t border-slate-200 dark:border-slate-700 bg-[#F8FAFC] dark:bg-slate-900/60 flex items-center gap-2"
      >
        <label htmlFor="ai-chat-input" className="sr-only">
          {t('chat.askCoach')}
        </label>
        <input
          id="ai-chat-input"
          type="text"
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          disabled={needsApiKey || isStreaming}
          placeholder={needsApiKey ? t('chat.configureFirst') : t('chat.placeholder')}
          className="flex-1 rounded-xl border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-800 px-3 py-2 text-xs text-slate-900 dark:text-slate-100 placeholder-slate-400 dark:placeholder-slate-500 focus:border-blue-600 dark:focus:border-blue-400 focus:outline-none focus:ring-1 focus:ring-blue-600 dark:focus:ring-blue-400 disabled:bg-slate-100 dark:disabled:bg-slate-900 disabled:text-slate-400"
        />

        {isStreaming ? (
          <button
            type="button"
            onClick={onStop}
            className="rounded-xl bg-red-600 hover:bg-red-700 px-3.5 py-2 text-xs font-semibold text-white shadow-xs transition-colors"
          >
            {t('buttons.stop')}
          </button>
        ) : (
          <button
            type="submit"
            disabled={needsApiKey || !draft.trim()}
            className="rounded-xl bg-blue-600 hover:bg-blue-700 disabled:opacity-50 px-3.5 py-2 text-xs font-semibold text-white shadow-xs transition-colors"
          >
            {t('buttons.send')}
          </button>
        )}
      </form>
    </section>
  )
}
