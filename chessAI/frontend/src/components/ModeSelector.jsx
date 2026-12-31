import { useI18n } from '../i18n/I18nContext'

const MODES = [
  { id: 'stockfish', labelKey: 'modes.stockfish', descKey: 'modes.stockfishDesc' },
  { id: 'ai', labelKey: 'modes.ai', descKey: 'modes.aiDesc' },
  { id: 'hybrid', labelKey: 'modes.hybrid', descKey: 'modes.hybridDesc' },
]

export default function ModeSelector({ mode, onChange }) {
  const { t } = useI18n()

  return (
    <div
      role="tablist"
      aria-label={t('modes.label')}
      className="inline-flex items-center rounded-xl bg-[#EDF2F7] dark:bg-slate-800 p-1 border border-slate-200 dark:border-slate-700"
    >
      {MODES.map((opt) => {
        const active = mode === opt.id
        return (
          <button
            key={opt.id}
            type="button"
            role="tab"
            aria-selected={active}
            title={t(opt.descKey)}
            onClick={() => onChange(opt.id)}
            className={`px-3 py-1.5 text-xs font-semibold rounded-lg transition-all ${
              active
                ? 'bg-white dark:bg-slate-700 text-blue-600 dark:text-blue-300 shadow-sm ring-1 ring-slate-200/80 dark:ring-slate-600'
                : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
            }`}
          >
            {t(opt.labelKey)}
          </button>
        )
      })}
    </div>
  )
}
