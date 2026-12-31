import { evalToWhitePercent, formatScore } from '../lib/chess'
import { useI18n } from '../i18n/I18nContext'

export default function EvalBar({ score, scoreText, flipped = false }) {
  const { t } = useI18n()
  const whitePercent = evalToWhitePercent(score)
  const displayLabel = score
    ? formatScore(score)
    : scoreText
      ? scoreText.split(' ')[0]
      : '0.00'

  const whiteLeads =
    score?.mate != null
      ? score.mate > 0
      : score?.cp != null
        ? score.cp >= 0
        : !displayLabel.startsWith('-')

  return (
    <div
      className="flex flex-col items-center justify-between h-full min-h-[280px] py-1 pr-2.5 shrink-0"
      data-flipped={flipped ? 'true' : 'false'}
    >
      {/* Score Pill */}
      <div
        data-testid="eval-text"
        className={`text-[11px] font-bold font-mono px-1.5 py-0.5 rounded-md border shadow-sm whitespace-nowrap ${
          whiteLeads
            ? 'bg-white dark:bg-slate-100 text-slate-900 border-slate-300 dark:border-slate-500'
            : 'bg-slate-800 dark:bg-slate-950 text-white border-slate-700 dark:border-slate-600'
        }`}
      >
        {displayLabel}
      </div>

      {/* Vertical Gauge */}
      <div
        role="meter"
        aria-label={t('board.evalLabel')}
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={Math.round(whitePercent)}
        aria-valuetext={displayLabel}
        className={`relative w-4 flex-1 my-2 rounded-full overflow-hidden bg-slate-800 dark:bg-slate-950 border border-slate-300 dark:border-slate-600 shadow-inner flex flex-col ${
          flipped ? 'justify-start' : 'justify-end'
        }`}
      >
        <div
          data-testid="eval-white"
          className="w-full bg-white dark:bg-slate-100 transition-all duration-300 ease-out"
          style={{ height: `${whitePercent}%` }}
        />
        {/* Center 0.00 marker */}
        <div
          aria-hidden="true"
          className="absolute left-0 right-0 top-1/2 h-px bg-emerald-500/80 pointer-events-none"
        />
      </div>

      {/* Side Indicator */}
      <span
        aria-hidden="true"
        className="text-[10px] font-semibold text-slate-500 dark:text-slate-400 uppercase tracking-wider"
      >
        {flipped ? 'B' : 'W'}
      </span>
    </div>
  )
}
