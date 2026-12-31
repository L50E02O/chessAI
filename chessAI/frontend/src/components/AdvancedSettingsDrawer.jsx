import { useEffect, useState } from 'react'
import { useI18n } from '../i18n/I18nContext'

const DEPTH_PRESETS = [10, 15, 20]

const GUIDANCE_OPTIONS = [
  { value: 'both', labelKey: 'settings.guidance.both' },
  { value: 'white', labelKey: 'settings.guidance.white' },
  { value: 'black', labelKey: 'settings.guidance.black' },
  { value: 'off', labelKey: 'settings.guidance.off' },
]

export default function AdvancedSettingsDrawer({ isOpen, onClose, providerConfig }) {
  const { t } = useI18n()
  const [showKey, setShowKey] = useState(false)

  useEffect(() => {
    if (!isOpen) return
    const handleKeyDown = (e) => {
      if (e.key === 'Escape') onClose()
    }
    document.addEventListener('keydown', handleKeyDown)
    return () => document.removeEventListener('keydown', handleKeyDown)
  }, [isOpen, onClose])

  if (!isOpen || !providerConfig) return null

  const {
    providers,
    provider,
    providerMeta,
    apiKey,
    persistConsent,
    baseUrl,
    models,
    modelsLoading,
    modelsError,
    selectedModel,
    manualModelId,
    depth,
    temperature,
    bestMoveGuidance,
    autoAnalyze,
    setProvider,
    setApiKey,
    setPersistConsent,
    clearKey,
    setBaseUrl,
    setSelectedModel,
    setManualModelId,
    setDepth,
    setTemperature,
    setBestMoveGuidance,
    setAutoAnalyze,
    discoverModels,
  } = providerConfig

  return (
    <div
      className="fixed inset-0 z-50 flex justify-end bg-slate-900/50 backdrop-blur-xs"
      onClick={onClose}
      data-testid="settings-drawer-backdrop"
    >
      <aside
        role="dialog"
        aria-modal="true"
        aria-labelledby="settings-drawer-title"
        className="w-full max-w-md h-full bg-white dark:bg-slate-800 border-l border-slate-200 dark:border-slate-700 shadow-2xl flex flex-col text-slate-900 dark:text-slate-100"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-700 flex items-center justify-between">
          <div>
            <h2 id="settings-drawer-title" className="text-base font-bold text-slate-900 dark:text-slate-100">
              {t('settings.title')}
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              {t('settings.subtitle')}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label={t('settings.close')}
            className="p-1.5 rounded-lg text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-slate-700 transition-colors"
          >
            ✕
          </button>
        </div>

        {/* Scrollable Body */}
        <div className="flex-1 overflow-y-auto p-5 space-y-6">
          {/* Stockfish Guidance & Auto-analyze Section */}
          <div className="space-y-4">
            {/* Best Move Guidance */}
            <div className="space-y-1.5">
              <label
                htmlFor="best-move-guidance-select"
                className="block text-xs font-bold uppercase tracking-wider text-slate-700 dark:text-slate-200"
              >
                {t('settings.bestMoveGuidance')}
              </label>
              <select
                id="best-move-guidance-select"
                value={bestMoveGuidance || 'both'}
                onChange={(e) => setBestMoveGuidance(e.target.value)}
                className="w-full rounded-xl border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-900 px-3 py-2 text-xs font-medium text-slate-900 dark:text-slate-100 focus:border-blue-600 dark:focus:border-blue-400 focus:outline-none focus:ring-1 focus:ring-blue-600 dark:focus:ring-blue-400"
              >
                {GUIDANCE_OPTIONS.map((opt) => (
                  <option key={opt.value} value={opt.value}>
                    {t(opt.labelKey)}
                  </option>
                ))}
              </select>
            </div>

            {/* Auto-analyze Toggle */}
            <div className="rounded-xl border border-slate-200 dark:border-slate-700 bg-[#F8FAFC] dark:bg-slate-900/70 p-3">
              <label className="flex items-start gap-2.5 cursor-pointer">
                <input
                  id="settings-auto-analyze"
                  type="checkbox"
                  checked={Boolean(autoAnalyze)}
                  onChange={(e) => setAutoAnalyze(e.target.checked)}
                  className="mt-0.5 rounded border-slate-300 dark:border-slate-600 text-emerald-600 focus:ring-emerald-600"
                />
                <span className="space-y-0.5">
                  <span className="block text-xs font-semibold text-slate-800 dark:text-slate-100">
                    {t('settings.autoAnalyze')}
                  </span>
                  <span className="block text-[11px] text-slate-500 dark:text-slate-400 leading-relaxed">
                    {t('settings.autoAnalyzeDesc')}
                  </span>
                </span>
              </label>
            </div>
          </div>

          <hr className="border-slate-200 dark:border-slate-700" />

          {/* Stockfish Depth Section */}
          <div className="space-y-3">
            <div className="flex items-center justify-between">
              <label
                htmlFor="stockfish-depth"
                className="text-xs font-bold uppercase tracking-wider text-slate-700 dark:text-slate-200"
              >
                {t('settings.stockfishDepth')}
              </label>
              <span className="font-mono text-xs font-bold text-emerald-700 dark:text-emerald-300 bg-emerald-50 dark:bg-emerald-950/60 border border-emerald-200 dark:border-emerald-700/70 px-2 py-0.5 rounded-md">
                {t('settings.depthLabel', { depth })}
              </span>
            </div>
            <input
              id="stockfish-depth"
              type="range"
              min={8}
              max={22}
              step={1}
              value={depth}
              onChange={(e) => setDepth(Number(e.target.value))}
              className="w-full accent-emerald-600"
            />
            <div className="flex items-center justify-between text-[11px] text-slate-500 dark:text-slate-400">
              <span>{t('settings.fast')}</span>
              <div className="flex items-center gap-1.5">
                {DEPTH_PRESETS.map((preset) => (
                  <button
                    key={preset}
                    type="button"
                    onClick={() => setDepth(preset)}
                    className={`px-2 py-0.5 rounded-md text-xs font-semibold border transition-colors ${
                      depth === preset
                        ? 'bg-emerald-600 text-white border-emerald-600'
                        : 'bg-[#F8FAFC] dark:bg-slate-900 text-slate-700 dark:text-slate-200 border-slate-200 dark:border-slate-600 hover:border-emerald-400'
                    }`}
                  >
                    {preset}
                  </button>
                ))}
              </div>
              <span>{t('settings.deep')}</span>
            </div>
          </div>

          <hr className="border-slate-200 dark:border-slate-700" />

          {/* AI Provider Section */}
          <div className="space-y-4">
            <h3 className="text-xs font-bold uppercase tracking-wider text-slate-700 dark:text-slate-200">
              {t('settings.aiCoachProvider')}
            </h3>

            {/* Provider Select */}
            <div className="space-y-1.5">
              <label htmlFor="ai-provider-select" className="block text-xs font-semibold text-slate-700 dark:text-slate-200">
                {t('settings.provider')}
              </label>
              <select
                id="ai-provider-select"
                value={provider}
                onChange={(e) => setProvider(e.target.value)}
                className="w-full rounded-xl border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-900 px-3 py-2 text-xs font-medium text-slate-900 dark:text-slate-100 focus:border-blue-600 dark:focus:border-blue-400 focus:outline-none focus:ring-1 focus:ring-blue-600 dark:focus:ring-blue-400"
              >
                {providers.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.label}
                  </option>
                ))}
              </select>
            </div>

            {/* API Key Input */}
            <div className="space-y-2">
              <div className="flex items-center justify-between">
                <label htmlFor="ai-api-key" className="block text-xs font-semibold text-slate-700 dark:text-slate-200">
                  {t('settings.apiKey')}{' '}
                  {!providerMeta.requiresKey && (
                    <span className="text-slate-400 dark:text-slate-500 font-normal">
                      {t('settings.optional')}
                    </span>
                  )}
                </label>
                {(apiKey || persistConsent) && (
                  <button
                    type="button"
                    onClick={clearKey}
                    className="text-[11px] font-semibold text-red-600 dark:text-red-400 hover:text-red-700 dark:hover:text-red-300"
                  >
                    {t('buttons.clearKey')}
                  </button>
                )}
              </div>

              <div className="flex items-center gap-1.5">
                <input
                  id="ai-api-key"
                  type={showKey ? 'text' : 'password'}
                  value={apiKey}
                  onChange={(e) => setApiKey(e.target.value)}
                  placeholder={providerMeta.keyPlaceholder}
                  autoComplete="off"
                  className="flex-1 rounded-xl border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-900 px-3 py-2 text-xs font-mono text-slate-900 dark:text-slate-100 placeholder-slate-400 dark:placeholder-slate-500 focus:border-blue-600 dark:focus:border-blue-400 focus:outline-none focus:ring-1 focus:ring-blue-600 dark:focus:ring-blue-400"
                />
                <button
                  type="button"
                  onClick={() => setShowKey((prev) => !prev)}
                  className="rounded-xl border border-slate-300 dark:border-slate-600 bg-[#F8FAFC] dark:bg-slate-900 hover:bg-slate-100 dark:hover:bg-slate-700 px-3 py-2 text-xs font-semibold text-slate-700 dark:text-slate-200 transition-colors"
                >
                  {showKey ? t('settings.hide') : t('settings.show')}
                </button>
              </div>

              {/* BYOK Consent Checkbox */}
              <div className="rounded-xl border border-slate-200 dark:border-slate-700 bg-[#F8FAFC] dark:bg-slate-900/70 p-3 space-y-1.5">
                <label className="flex items-start gap-2 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={persistConsent}
                    onChange={(e) => setPersistConsent(e.target.checked)}
                    className="mt-0.5 rounded border-slate-300 dark:border-slate-600 text-blue-600 focus:ring-blue-600"
                  />
                  <span className="text-xs font-semibold text-slate-800 dark:text-slate-100">
                    {t('settings.byokOptInLabel')}
                  </span>
                </label>
                <p className="text-[11px] text-slate-600 dark:text-slate-400 leading-relaxed pl-6">
                  {persistConsent ? t('settings.byokOptInWarning') : t('settings.byokMemoryNote')}
                </p>
              </div>
            </div>

            {/* Base URL Input */}
            <div className="space-y-1.5">
              <label htmlFor="ai-base-url" className="block text-xs font-semibold text-slate-700 dark:text-slate-200">
                {t('settings.baseUrl')}{' '}
                {!providerMeta.requiresBaseUrl && (
                  <span className="text-slate-400 dark:text-slate-500 font-normal">
                    {t('settings.optionalOverride')}
                  </span>
                )}
              </label>
              <input
                id="ai-base-url"
                type="url"
                value={baseUrl}
                onChange={(e) => setBaseUrl(e.target.value)}
                placeholder={providerMeta.defaultBaseUrl}
                className="w-full rounded-xl border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-900 px-3 py-2 text-xs font-mono text-slate-900 dark:text-slate-100 placeholder-slate-400 dark:placeholder-slate-500 focus:border-blue-600 dark:focus:border-blue-400 focus:outline-none focus:ring-1 focus:ring-blue-600 dark:focus:ring-blue-400"
              />
            </div>

            {/* Dynamic Model Discovery */}
            <div className="space-y-2">
              <div className="flex items-center justify-between">
                <label htmlFor="ai-model-select" className="block text-xs font-semibold text-slate-700 dark:text-slate-200">
                  {t('settings.model')}
                </label>
                <button
                  type="button"
                  disabled={modelsLoading}
                  onClick={() => discoverModels(true)}
                  className="inline-flex items-center gap-1 rounded-lg bg-blue-50 dark:bg-blue-950/60 hover:bg-blue-100 dark:hover:bg-blue-900/60 border border-blue-200 dark:border-blue-800 px-2.5 py-1 text-[11px] font-semibold text-blue-700 dark:text-blue-300 disabled:opacity-50 transition-colors"
                >
                  {modelsLoading
                    ? t('settings.fetching')
                    : models.length > 0
                      ? t('settings.refreshModels')
                      : t('settings.fetchModels')}
                </button>
              </div>

              <select
                id="ai-model-select"
                value={selectedModel}
                onChange={(e) => setSelectedModel(e.target.value)}
                disabled={models.length === 0}
                className="w-full rounded-xl border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-900 px-3 py-2 text-xs text-slate-900 dark:text-slate-100 disabled:bg-slate-100 dark:disabled:bg-slate-900/50 disabled:text-slate-500 focus:border-blue-600 dark:focus:border-blue-400 focus:outline-none focus:ring-1 focus:ring-blue-600 dark:focus:ring-blue-400"
              >
                {models.length === 0 ? (
                  <option value="">{t('settings.noModelsLoaded')}</option>
                ) : (
                  models.map((m) => (
                    <option key={m.id} value={m.id}>
                      {m.label || m.id}
                    </option>
                  ))
                )}
              </select>

              {modelsError && (
                <p role="alert" className="text-xs text-red-600 dark:text-red-400">
                  {modelsError}
                </p>
              )}

              <div className="space-y-1">
                <label htmlFor="ai-manual-model" className="block text-[11px] font-semibold text-slate-600 dark:text-slate-300">
                  {t('settings.manualModelHint')}
                </label>
                <input
                  id="ai-manual-model"
                  type="text"
                  value={manualModelId}
                  onChange={(e) => setManualModelId(e.target.value)}
                  placeholder={t('settings.manualModelPlaceholder')}
                  className="w-full rounded-xl border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-900 px-3 py-2 text-xs font-mono text-slate-900 dark:text-slate-100 placeholder-slate-400 dark:placeholder-slate-500 focus:border-blue-600 dark:focus:border-blue-400 focus:outline-none focus:ring-1 focus:ring-blue-600 dark:focus:ring-blue-400"
                />
              </div>
            </div>

            {/* AI Temperature */}
            <div className="space-y-2">
              <div className="flex items-center justify-between">
                <label htmlFor="ai-temperature" className="text-xs font-semibold text-slate-700 dark:text-slate-200">
                  {t('settings.aiTemperature')}
                </label>
                <span className="font-mono text-xs font-bold text-blue-700 dark:text-blue-300 bg-blue-50 dark:bg-blue-950/60 border border-blue-200 dark:border-blue-800 px-2 py-0.5 rounded-md">
                  {temperature.toFixed(2)}
                </span>
              </div>
              <input
                id="ai-temperature"
                type="range"
                min={0}
                max={1}
                step={0.05}
                value={temperature}
                onChange={(e) => setTemperature(Number(e.target.value))}
                className="w-full accent-blue-600"
              />
              <div className="flex justify-between text-[11px] text-slate-500 dark:text-slate-400">
                <span>{t('settings.precise')}</span>
                <span>{t('settings.balanced')}</span>
                <span>{t('settings.creative')}</span>
              </div>
            </div>
          </div>
        </div>

        {/* Footer */}
        <div className="px-5 py-3 border-t border-slate-200 dark:border-slate-700 bg-[#F8FAFC] dark:bg-slate-900/60 flex justify-end">
          <button
            type="button"
            onClick={onClose}
            className="rounded-xl bg-blue-600 hover:bg-blue-700 px-4 py-2 text-xs font-semibold text-white shadow-xs transition-colors"
          >
            {t('buttons.done')}
          </button>
        </div>
      </aside>
    </div>
  )
}
