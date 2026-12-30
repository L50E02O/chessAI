import { evalToWhitePercent, formatScore } from '../lib/chess'

export default function EvalBar({ score, scoreText, flipped = false }) {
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
            ? 'bg-white text-slate-900 border-slate-300'
            : 'bg-slate-800 text-white border-slate-700'
        }`}
      >
        {displayLabel}
      </div>

      {/* Vertical Gauge */}
      <div
        role="meter"
        aria-label="Position evaluation"
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={Math.round(whitePercent)}
        aria-valuetext={displayLabel}
        className={`relative w-4 flex-1 my-2 rounded-full overflow-hidden bg-slate-800 border border-slate-300 shadow-inner flex flex-col ${
          flipped ? 'justify-start' : 'justify-end'
        }`}
      >
        <div
          data-testid="eval-white"
          className="w-full bg-white transition-all duration-300 ease-out"
          style={{ height: `${whitePercent}%` }}
        />
        {/* Center 0.00 marker */}
        <div
          aria-hidden="true"
          className="absolute left-0 right-0 top-1/2 h-px bg-emerald-500/70 pointer-events-none"
        />
      </div>

      {/* Side Indicator */}
      <span
        aria-hidden="true"
        className="text-[10px] font-semibold text-slate-500 uppercase tracking-wider"
      >
        {flipped ? 'B' : 'W'}
      </span>
    </div>
  )
}
