import { useEffect, useMemo, useState } from 'react'
import { parseImport, sanitizeAndValidateFen } from '../lib/chess'

const PRESETS = [
  {
    name: 'After 1. e4',
    fen: 'rnbqkbnr/pppppppp/8/8/4P3/8/PPPP1PPP/RNBQKBNR b KQkq e3 0 1',
  },
  {
    name: 'Starting Position',
    fen: 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1',
  },
  {
    name: 'Sicilian Defense',
    fen: 'rnbqkbnr/pp1ppppp/8/2p5/4P3/8/PPPP1PPP/RNBQKBNR w KQkq c6 0 2',
  },
  {
    name: "Queen's Gambit",
    fen: 'rnbqkbnr/ppp1pppp/8/3p4/2PP4/8/PP2PPPP/RNBQKBNR b KQkq c3 0 2',
  },
]

function ImportModalContent({ onClose, onImport }) {
  const [inputText, setInputText] = useState('')
  const [error, setError] = useState(null)

  useEffect(() => {
    const handleKeyDown = (e) => {
      if (e.key === 'Escape') {
        onClose()
      }
    }
    document.addEventListener('keydown', handleKeyDown)
    return () => document.removeEventListener('keydown', handleKeyDown)
  }, [onClose])

  const normalizationWarnings = useMemo(() => {
    const trimmed = inputText.trim()
    if (!trimmed || trimmed.includes('[') || !trimmed.split(/\s+/)[0].includes('/')) {
      return []
    }
    const check = sanitizeAndValidateFen(trimmed)
    return check.valid && check.warnings.length > 0 ? check.warnings : []
  }, [inputText])

  const handleApply = () => {
    try {
      const parsed = parseImport(inputText)
      setError(null)
      onImport(parsed)
      onClose()
    } catch (err) {
      setError(err.message)
    }
  }

  const handleSelectPreset = (fen) => {
    setInputText(fen)
    setError(null)
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/40 backdrop-blur-xs p-4"
      onClick={onClose}
      data-testid="import-modal-backdrop"
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="import-modal-title"
        className="w-full max-w-lg rounded-2xl border border-slate-200 bg-white p-5 shadow-xl text-slate-900"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between pb-3 border-b border-slate-200">
          <div className="flex items-center gap-2">
            <svg className="w-5 h-5 text-blue-600" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M4 16v1a3 3 0 003 3h10a3 3 0 003-3v-1m-4-8l-4-4m0 0L8 8m4-4v12" />
            </svg>
            <h3 id="import-modal-title" className="text-base font-bold text-slate-900">
              Import FEN or PGN
            </h3>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close import dialog"
            className="p-1.5 rounded-lg text-slate-500 hover:text-slate-900 hover:bg-slate-100 transition-colors"
          >
            ✕
          </button>
        </div>

        <div className="mt-4 space-y-4">
          <div>
            <label htmlFor="fen-input" className="block text-xs font-semibold text-slate-700 mb-1.5">
              FEN / PGN string:
            </label>
            <textarea
              id="fen-input"
              rows={3}
              value={inputText}
              onChange={(e) => {
                setInputText(e.target.value)
                setError(null)
              }}
              placeholder="e.g. rnbqkbnr/pppppppp/8/8/4P3/8/PPPP1PPP/RNBQKBNR b KQkq e3 0 1"
              className="w-full rounded-xl border border-slate-300 bg-slate-50 p-2.5 text-xs font-mono text-slate-900 placeholder-slate-400 focus:border-blue-600 focus:bg-white focus:outline-none focus:ring-1 focus:ring-blue-600"
            />
            {error && (
              <p role="alert" className="mt-1.5 text-xs font-medium text-red-600">
                {error}
              </p>
            )}
            {!error && normalizationWarnings.length > 0 && (
              <div
                role="status"
                className="mt-1.5 rounded-lg border border-amber-200 bg-amber-50 px-2.5 py-1.5 text-xs text-amber-800"
              >
                {normalizationWarnings.join(' ')}
              </div>
            )}
          </div>

          <div>
            <span className="block text-xs font-semibold text-slate-600 mb-1.5">
              Or choose a preset position:
            </span>
            <div className="grid grid-cols-2 gap-2">
              {PRESETS.map((preset) => (
                <button
                  key={preset.name}
                  type="button"
                  onClick={() => handleSelectPreset(preset.fen)}
                  className="px-3 py-2 rounded-xl border border-slate-200 bg-[#F8FAFC] hover:bg-blue-50/50 hover:border-blue-300 text-left text-xs text-slate-700 transition-colors"
                >
                  <p className="font-semibold text-slate-900 truncate">{preset.name}</p>
                  <p className="text-[10px] text-slate-500 font-mono truncate">{preset.fen}</p>
                </button>
              ))}
            </div>
          </div>
        </div>

        <div className="mt-5 flex items-center justify-end gap-2 border-t border-slate-200 pt-3">
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg px-3.5 py-1.5 text-xs font-semibold text-slate-600 hover:bg-slate-100 hover:text-slate-900 transition-colors"
          >
            Cancel
          </button>
          <button
            type="button"
            onClick={handleApply}
            className="rounded-lg bg-blue-600 hover:bg-blue-700 px-4 py-1.5 text-xs font-semibold text-white shadow-sm transition-colors"
          >
            Load Position
          </button>
        </div>
      </div>
    </div>
  )
}

export default function ImportModal({ isOpen, onClose, onImport }) {
  if (!isOpen) return null
  return <ImportModalContent onClose={onClose} onImport={onImport} />
}
