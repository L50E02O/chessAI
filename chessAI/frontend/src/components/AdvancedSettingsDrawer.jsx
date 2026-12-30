import { useEffect, useState } from 'react'

const DEPTH_PRESETS = [10, 15, 20]

export default function AdvancedSettingsDrawer({ isOpen, onClose, providerConfig }) {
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
    setProvider,
    setApiKey,
    setPersistConsent,
    clearKey,
    setBaseUrl,
    setSelectedModel,
    setManualModelId,
    setDepth,
    setTemperature,
    discoverModels,
  } = providerConfig

  return (
    <div
      className="fixed inset-0 z-50 flex justify-end bg-slate-900/40 backdrop-blur-xs"
      onClick={onClose}
      data-testid="settings-drawer-backdrop"
    >
      <aside
        role="dialog"
        aria-modal="true"
        aria-labelledby="settings-drawer-title"
        className="w-full max-w-md h-full bg-white border-l border-slate-200 shadow-2xl flex flex-col text-slate-900"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between">
          <div>
            <h2 id="settings-drawer-title" className="text-base font-bold text-slate-900">
              Advanced Settings
            </h2>
            <p className="text-xs text-slate-500">
              Configure Stockfish depth and BYOK AI providers
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close settings drawer"
            className="p-1.5 rounded-lg text-slate-500 hover:text-slate-900 hover:bg-slate-100 transition-colors"
          >
            ✕
          </button>
        </div>

        {/* Scrollable Body */}
        <div className="flex-1 overflow-y-auto p-5 space-y-6">
          {/* Stockfish Depth Section */}
          <div className="space-y-3">
            <div className="flex items-center justify-between">
              <label htmlFor="stockfish-depth" className="text-xs font-bold uppercase tracking-wider text-slate-700">
                Stockfish Search Depth
              </label>
              <span className="font-mono text-xs font-bold text-emerald-700 bg-emerald-50 border border-emerald-200 px-2 py-0.5 rounded-md">
                Depth {depth}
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
            <div className="flex items-center justify-between text-[11px] text-slate-500">
              <span>Fast (8)</span>
              <div className="flex items-center gap-1.5">
                {DEPTH_PRESETS.map((preset) => (
                  <button
                    key={preset}
                    type="button"
                    onClick={() => setDepth(preset)}
                    className={`px-2 py-0.5 rounded-md text-xs font-semibold border transition-colors ${
                      depth === preset
                        ? 'bg-emerald-600 text-white border-emerald-600'
                        : 'bg-[#F8FAFC] text-slate-700 border-slate-200 hover:border-emerald-400'
                    }`}
                  >
                    {preset}
                  </button>
                ))}
              </div>
              <span>Deep (22)</span>
            </div>
          </div>

          <hr className="border-slate-200" />

          {/* AI Provider Section */}
          <div className="space-y-4">
            <h3 className="text-xs font-bold uppercase tracking-wider text-slate-700">
              AI Coach Provider (BYOK)
            </h3>

            {/* Provider Select */}
            <div className="space-y-1.5">
              <label htmlFor="ai-provider-select" className="block text-xs font-semibold text-slate-700">
                Provider
              </label>
              <select
                id="ai-provider-select"
                value={provider}
                onChange={(e) => setProvider(e.target.value)}
                className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs font-medium text-slate-900 focus:border-blue-600 focus:outline-none focus:ring-1 focus:ring-blue-600"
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
                <label htmlFor="ai-api-key" className="block text-xs font-semibold text-slate-700">
                  API Key {!providerMeta.requiresKey && <span className="text-slate-400 font-normal">(optional)</span>}
                </label>
                {(apiKey || persistConsent) && (
                  <button
                    type="button"
                    onClick={clearKey}
                    className="text-[11px] font-semibold text-red-600 hover:text-red-700"
                  >
                    Clear saved key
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
                  className="flex-1 rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs font-mono text-slate-900 placeholder-slate-400 focus:border-blue-600 focus:outline-none focus:ring-1 focus:ring-blue-600"
                />
                <button
                  type="button"
                  onClick={() => setShowKey((prev) => !prev)}
                  className="rounded-xl border border-slate-300 bg-[#F8FAFC] hover:bg-slate-100 px-3 py-2 text-xs font-semibold text-slate-700 transition-colors"
                >
                  {showKey ? 'Hide' : 'Show'}
                </button>
              </div>

              {/* BYOK Consent Checkbox */}
              <div className="rounded-xl border border-slate-200 bg-[#F8FAFC] p-3 space-y-1.5">
                <label className="flex items-start gap-2 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={persistConsent}
                    onChange={(e) => setPersistConsent(e.target.checked)}
                    className="mt-0.5 rounded border-slate-300 text-blue-600 focus:ring-blue-600"
                  />
                  <span className="text-xs font-semibold text-slate-800">
                    Remember API key in this browser (localStorage)
                  </span>
                </label>
                <p className="text-[11px] text-slate-600 leading-relaxed pl-6">
                  {persistConsent
                    ? 'Warning: Your API key is stored in browser localStorage and can be read by scripts on this origin. Uncheck or clear anytime.'
                    : 'Unchecked by default: your API key is kept only in memory for this tab session and cleared on reload.'}
                </p>
              </div>
            </div>

            {/* Base URL Input */}
            <div className="space-y-1.5">
              <label htmlFor="ai-base-url" className="block text-xs font-semibold text-slate-700">
                Base URL{' '}
                {!providerMeta.requiresBaseUrl && (
                  <span className="text-slate-400 font-normal">(optional override)</span>
                )}
              </label>
              <input
                id="ai-base-url"
                type="url"
                value={baseUrl}
                onChange={(e) => setBaseUrl(e.target.value)}
                placeholder={providerMeta.defaultBaseUrl}
                className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs font-mono text-slate-900 placeholder-slate-400 focus:border-blue-600 focus:outline-none focus:ring-1 focus:ring-blue-600"
              />
            </div>

            {/* Dynamic Model Discovery */}
            <div className="space-y-2">
              <div className="flex items-center justify-between">
                <label htmlFor="ai-model-select" className="block text-xs font-semibold text-slate-700">
                  Model
                </label>
                <button
                  type="button"
                  disabled={modelsLoading}
                  onClick={() => discoverModels(true)}
                  className="inline-flex items-center gap-1 rounded-lg bg-blue-50 hover:bg-blue-100 border border-blue-200 px-2.5 py-1 text-[11px] font-semibold text-blue-700 disabled:opacity-50 transition-colors"
                >
                  {modelsLoading ? 'Fetching...' : models.length > 0 ? 'Refresh Models' : 'Fetch Models'}
                </button>
              </div>

              <select
                id="ai-model-select"
                value={selectedModel}
                onChange={(e) => setSelectedModel(e.target.value)}
                disabled={models.length === 0}
                className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs text-slate-900 disabled:bg-slate-100 disabled:text-slate-500 focus:border-blue-600 focus:outline-none focus:ring-1 focus:ring-blue-600"
              >
                {models.length === 0 ? (
                  <option value="">Click &ldquo;Fetch Models&rdquo; or enter a manual ID below</option>
                ) : (
                  models.map((m) => (
                    <option key={m.id} value={m.id}>
                      {m.label || m.id}
                    </option>
                  ))
                )}
              </select>

              {modelsError && (
                <p role="alert" className="text-xs text-red-600">
                  {modelsError}
                </p>
              )}

              <div className="space-y-1">
                <label htmlFor="ai-manual-model" className="block text-[11px] font-semibold text-slate-600">
                  Manual Model ID (overrides selection)
                </label>
                <input
                  id="ai-manual-model"
                  type="text"
                  value={manualModelId}
                  onChange={(e) => setManualModelId(e.target.value)}
                  placeholder="e.g. gpt-4o-mini, claude-3-5-sonnet-latest, llama3.2"
                  className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs font-mono text-slate-900 placeholder-slate-400 focus:border-blue-600 focus:outline-none focus:ring-1 focus:ring-blue-600"
                />
              </div>
            </div>

            {/* AI Temperature */}
            <div className="space-y-2">
              <div className="flex items-center justify-between">
                <label htmlFor="ai-temperature" className="text-xs font-semibold text-slate-700">
                  AI Temperature
                </label>
                <span className="font-mono text-xs font-bold text-blue-700 bg-blue-50 border border-blue-200 px-2 py-0.5 rounded-md">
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
              <div className="flex justify-between text-[11px] text-slate-500">
                <span>Precise (0.0)</span>
                <span>Balanced (0.3)</span>
                <span>Creative (1.0)</span>
              </div>
            </div>
          </div>
        </div>

        {/* Footer */}
        <div className="px-5 py-3 border-t border-slate-200 bg-[#F8FAFC] flex justify-end">
          <button
            type="button"
            onClick={onClose}
            className="rounded-xl bg-blue-600 hover:bg-blue-700 px-4 py-2 text-xs font-semibold text-white shadow-xs transition-colors"
          >
            Done
          </button>
        </div>
      </aside>
    </div>
  )
}
