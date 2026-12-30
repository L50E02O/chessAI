const MODES = [
  { id: 'stockfish', label: 'Stockfish', description: 'Pure engine analysis' },
  { id: 'ai', label: 'AI', description: 'Conversational AI coach' },
  { id: 'hybrid', label: 'Hybrid', description: 'Stockfish + AI coach' },
]

export default function ModeSelector({ mode, onChange }) {
  return (
    <div
      role="tablist"
      aria-label="Analysis mode"
      className="inline-flex items-center rounded-xl bg-[#EDF2F7] p-1 border border-slate-200"
    >
      {MODES.map((opt) => {
        const active = mode === opt.id
        return (
          <button
            key={opt.id}
            type="button"
            role="tab"
            aria-selected={active}
            title={opt.description}
            onClick={() => onChange(opt.id)}
            className={`px-3 py-1.5 text-xs font-semibold rounded-lg transition-all ${
              active
                ? 'bg-white text-blue-600 shadow-sm ring-1 ring-slate-200/80'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            {opt.label}
          </button>
        )
      })}
    </div>
  )
}
