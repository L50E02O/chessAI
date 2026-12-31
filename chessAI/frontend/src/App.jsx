import { useEffect, useMemo, useState } from 'react'
import { Chess } from 'chess.js'
import ChessBoard from './components/ChessBoard'
import EvalBar from './components/EvalBar'
import ImportModal from './components/ImportModal'
import ModeSelector from './components/ModeSelector'
import ContextualChat from './components/ContextualChat'
import AdvancedSettingsDrawer from './components/AdvancedSettingsDrawer'
import { useChessGame } from './hooks/useChessGame'
import { useStockfishAnalysis } from './hooks/useStockfishAnalysis'
import { useProviderConfig } from './hooks/useProviderConfig'
import { useAiChat } from './hooks/useAiChat'
import { useTheme } from './hooks/useTheme'
import { I18nProvider, useI18n } from './i18n/I18nContext'
import { clearContext } from './services/api'
import { START_FEN, getGameOverInfo, shouldShowBestMove } from './lib/chess'

function buildGameOverInfo(fen, historyFens = [], historyMoves = [], historyIndex = 0) {
  try {
    if (historyMoves.length > 0 && historyIndex > 0) {
      const startFen = historyFens[0] || START_FEN
      const replay = new Chess()
      if (startFen !== START_FEN) {
        replay.load(startFen)
      }
      const movesToPlay = historyMoves.slice(0, historyIndex)
      let replayedAll = true
      for (const san of movesToPlay) {
        if (!replay.move(san)) {
          replayedAll = false
          break
        }
      }
      if (replayedAll && replay.fen() === fen) {
        return getGameOverInfo(fen, replay)
      }
    }
    return getGameOverInfo(fen)
  } catch {
    return { isGameOver: false, isDraw: false, reason: null, winner: null }
  }
}

function getGameOverBannerText(gameOverInfo, t) {
  if (!gameOverInfo?.isGameOver) return ''
  switch (gameOverInfo.reason) {
    case 'checkmate':
      return gameOverInfo.winner === 'w'
        ? t('gameOver.checkmateWhite')
        : t('gameOver.checkmateBlack')
    case 'stalemate':
      return t('gameOver.stalemate')
    case 'insufficient_material':
      return t('gameOver.insufficientMaterial')
    case 'threefold_repetition':
      return t('gameOver.threefoldRepetition')
    case 'fifty_move_rule':
      return t('gameOver.fiftyMoveRule')
    case 'draw':
      return t('gameOver.draw')
    default:
      return ''
  }
}

export function AppContent() {
  const { locale, setLocale, t } = useI18n()
  const { isDark, toggleTheme } = useTheme()

  const game = useChessGame(START_FEN)
  const stockfish = useStockfishAnalysis()
  const providerConfig = useProviderConfig('openai')
  const aiChat = useAiChat(game.fen)

  // UI state
  const [isImportOpen, setIsImportOpen] = useState(false)
  const [isSettingsOpen, setIsSettingsOpen] = useState(false)
  const [copiedFen, setCopiedFen] = useState(false)
  const [fenDraftState, setFenDraftState] = useState({ baseFen: game.fen, value: game.fen })
  const [fenError, setFenError] = useState(null)

  const fenInputValue =
    fenDraftState.baseFen === game.fen ? fenDraftState.value : game.fen
  const isFenDirty = fenInputValue.trim() !== game.fen.trim()

  const gameOverInfo = useMemo(
    () =>
      buildGameOverInfo(
        game.fen,
        game.historyFens,
        game.historyMoves,
        game.historyIndex
      ),
    [game.fen, game.historyFens, game.historyMoves, game.historyIndex]
  )

  const gameOverText = useMemo(
    () => getGameOverBannerText(gameOverInfo, t),
    [gameOverInfo, t]
  )

  // Stop & clear Stockfish whenever position reaches a terminal state
  useEffect(() => {
    if (gameOverInfo.isGameOver) {
      stockfish.stopAnalysis()
      stockfish.clearAnalysis()
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [gameOverInfo.isGameOver])

  // Resolve board orientation from persisted boardOrientation preference
  const resolvedBoardOrientation = useMemo(() => {
    if (providerConfig.boardOrientation === 'front') return 'front'
    if (providerConfig.boardOrientation === 'back') return 'back'
    return game.turn === 'b' ? 'back' : 'front'
  }, [providerConfig.boardOrientation, game.turn])

  const isBoardFlipped = resolvedBoardOrientation === 'back'

  const showBestMove =
    aiChat.mode !== 'ai' &&
    !gameOverInfo.isGameOver &&
    shouldShowBestMove(providerConfig.bestMoveGuidance, game.turn)

  const stockfishContext = useMemo(() => {
    if (aiChat.mode === 'ai') return null
    if (!stockfish.bestMoveText && stockfish.lines.length === 0) return null
    return {
      fen: stockfish.lastAnalyzedFen || game.fen,
      depth: providerConfig.depth,
      best_move: stockfish.bestMoveText,
      best_move_uci: stockfish.bestMoveUci,
      score: stockfish.evalScore,
      score_text: stockfish.scoreText,
      lines: stockfish.lines.slice(0, 3),
    }
  }, [
    aiChat.mode,
    game.fen,
    providerConfig.depth,
    stockfish.bestMoveText,
    stockfish.bestMoveUci,
    stockfish.evalScore,
    stockfish.lastAnalyzedFen,
    stockfish.lines,
    stockfish.scoreText,
  ])

  const syncAfterPositionChange = (
    targetFen,
    targetTurn,
    nextHistoryFens,
    nextHistoryMoves,
    nextHistoryIndex
  ) => {
    // Synchronously invalidate previous Stockfish analysis before starting any new run
    stockfish.clearAnalysis()

    const nextGameOver = buildGameOverInfo(
      targetFen,
      nextHistoryFens,
      nextHistoryMoves,
      nextHistoryIndex
    )
    if (nextGameOver.isGameOver) {
      stockfish.stopAnalysis()
      return
    }

    if (providerConfig.autoAnalyze && aiChat.mode !== 'ai') {
      stockfish.analyze(targetFen, targetTurn, providerConfig.depth)
    }
  }

  const handleModeChange = (nextMode) => {
    aiChat.setMode(nextMode)
    if (nextMode === 'ai') {
      stockfish.stopAnalysis()
      stockfish.clearAnalysis()
    }
  }

  const handleBoardMove = (from, to, promotion = 'q') => {
    if (gameOverInfo.isGameOver) return
    const result = game.makeMove(from, to, promotion)
    if (result) {
      setFenError(null)
      const nextFens = [...game.historyFens.slice(0, game.historyIndex + 1), result.fen]
      const nextMoves = [...game.historyMoves.slice(0, game.historyIndex), result.move.san]
      syncAfterPositionChange(
        result.fen,
        result.turn,
        nextFens,
        nextMoves,
        nextFens.length - 1
      )
    }
  }

  const handleGoToMove = (index) => {
    const result = game.goToMove(index)
    if (result) {
      setFenError(null)
      syncAfterPositionChange(
        result.fen,
        result.turn,
        game.historyFens,
        game.historyMoves,
        index
      )
    }
  }

  const handleImport = (parsed) => {
    try {
      const result = game.importPosition(parsed)
      setFenError(null)
      syncAfterPositionChange(
        result.fen,
        result.turn,
        result.fens,
        result.moves,
        result.fens.length - 1
      )
    } catch (err) {
      stockfish.setError(err.message)
    }
  }

  const handleTurnChange = (color) => {
    try {
      const nextFen = game.setTurn(color)
      setFenError(null)
      syncAfterPositionChange(nextFen, color, [nextFen], [], 0)
    } catch (err) {
      stockfish.setError(err.message)
    }
  }

  const handleApplyFenInput = (e) => {
    e.preventDefault()
    try {
      const validation = game.loadFen(fenInputValue)
      setFenError(null)
      const nextTurn = validation.fen.split(' ')[1] || 'w'
      syncAfterPositionChange(validation.fen, nextTurn, [validation.fen], [], 0)
    } catch (err) {
      setFenError(err.message)
    }
  }

  const handleCopyFen = () => {
    if (navigator.clipboard?.writeText) {
      navigator.clipboard.writeText(game.fen).catch(() => {})
    }
    setCopiedFen(true)
    setTimeout(() => setCopiedFen(false), 1800)
  }

  const handleFlipBoard = () => {
    providerConfig.setBoardOrientation(isBoardFlipped ? 'front' : 'back')
  }

  const handleClear = async () => {
    game.reset()
    stockfish.resetAnalysis()
    setFenError(null)
    await clearContext().catch(() => {})
  }

  const handleSendChat = (promptText) => {
    aiChat.sendMessage(promptText, {
      provider: providerConfig.provider,
      apiKey: providerConfig.apiKey,
      baseUrl: providerConfig.baseUrl,
      model: providerConfig.activeModel,
      temperature: providerConfig.temperature,
      fen: game.fen,
      turn: game.turn,
      historyMoves: game.historyMoves.slice(0, game.historyIndex),
      gameOverInfo,
      stockfishContext: aiChat.mode === 'hybrid' ? stockfishContext : null,
      mode: aiChat.mode,
      locale,
    })
  }

  const translatedStatus = useMemo(() => {
    if (stockfish.isLoading) {
      return t('status.analyzingDepth', {
        depth: stockfish.activeDepth || providerConfig.depth,
      })
    }
    const raw = String(stockfish.status || '').toLowerCase()
    if (raw === 'stopped') return t('status.stopped')
    if (raw.startsWith('error') || raw.includes('error')) return t('status.error')
    return t('status.ready')
  }, [stockfish.isLoading, stockfish.activeDepth, stockfish.status, providerConfig.depth, t])

  const visibleLines = stockfish.lines.slice(0, 3)

  return (
    <div className="min-h-screen bg-[#F8FAFC] dark:bg-[#0F172A] text-[#0F172A] dark:text-[#F1F5F9] flex flex-col transition-colors duration-150">
      {/* 1. Clean Header */}
      <header className="sticky top-0 z-30 bg-white/95 dark:bg-[#1E293B]/95 backdrop-blur-xs border-b border-slate-200 dark:border-slate-700 px-4 sm:px-6 py-3">
        <div className="max-w-7xl mx-auto flex items-center justify-between gap-3 flex-wrap">
          {/* Brand + Engine Badge */}
          <div className="flex items-center gap-3 flex-wrap">
            <div className="flex items-center gap-2">
              <div className="w-8 h-8 rounded-xl bg-blue-600 text-white flex items-center justify-center shadow-xs">
                <svg className="w-4 h-4" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
                  <path d="M19 3H5c-1.1 0-2 .9-2 2v14c0 1.1.9 2 2 2h14c1.1 0 2-.9 2-2V5c0-1.1-.9-2-2-2zM9 19H5v-4h4v4zm0-6H5V9h4v4zm0-6H5V5h4v2zm6 12h-4v-4h4v4zm0-6h-4V9h4v4zm0-6h-4V5h4v2zm6 12h-4v-4h4v4zm0-6h-4V9h4v4zm0-6h-4V5h4v2z" />
                </svg>
              </div>
              <h1 className="text-base sm:text-lg font-extrabold tracking-tight text-slate-900 dark:text-slate-100">
                {t('header.title')}
              </h1>
            </div>

            {/* Real Stockfish Engine Badge */}
            <div className="inline-flex items-center gap-1.5 rounded-full bg-emerald-50 dark:bg-emerald-950/60 border border-emerald-200 dark:border-emerald-700/70 px-2.5 py-1 text-xs font-semibold text-emerald-800 dark:text-emerald-200">
              <span
                className={`h-2 w-2 rounded-full ${
                  stockfish.isLoading ? 'bg-amber-500 animate-pulse' : 'bg-emerald-600 dark:bg-emerald-400'
                }`}
                aria-hidden="true"
              />
              <span>{stockfish.engineName || t('header.engineBadge')}</span>
            </div>

            {/* Status Pill */}
            <span
              data-testid="engine-status"
              className="hidden sm:inline-flex items-center rounded-full bg-[#EDF2F7] dark:bg-slate-800 border border-transparent dark:border-slate-700 px-2.5 py-1 text-[11px] font-medium text-slate-600 dark:text-slate-300"
            >
              {translatedStatus}
            </span>
          </div>

          {/* Center: ModeSelector */}
          <ModeSelector mode={aiChat.mode} onChange={handleModeChange} />

          {/* Right: Language + Theme + Import + Settings */}
          <div className="flex items-center gap-2 flex-wrap">
            {/* Compact EN / ES Language Toggle */}
            <div
              role="group"
              aria-label={t('header.switchLanguage')}
              className="inline-flex items-center rounded-xl bg-[#EDF2F7] dark:bg-slate-800 p-0.5 border border-slate-200 dark:border-slate-700"
            >
              <button
                type="button"
                aria-pressed={locale === 'en'}
                onClick={() => setLocale('en')}
                className={`px-2 py-1 text-[11px] font-bold rounded-lg transition-colors ${
                  locale === 'en'
                    ? 'bg-white dark:bg-slate-700 text-blue-600 dark:text-blue-300 shadow-xs'
                    : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
                }`}
              >
                EN
              </button>
              <button
                type="button"
                aria-pressed={locale === 'es'}
                onClick={() => setLocale('es')}
                className={`px-2 py-1 text-[11px] font-bold rounded-lg transition-colors ${
                  locale === 'es'
                    ? 'bg-white dark:bg-slate-700 text-blue-600 dark:text-blue-300 shadow-xs'
                    : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
                }`}
              >
                ES
              </button>
            </div>

            {/* Light / Dark Theme Toggle */}
            <button
              type="button"
              onClick={toggleTheme}
              aria-label={t('header.toggleTheme')}
              aria-pressed={isDark}
              title={isDark ? t('settings.themeLight') : t('settings.themeDark')}
              className="inline-flex items-center justify-center rounded-xl bg-white dark:bg-slate-800 hover:bg-slate-50 dark:hover:bg-slate-700 border border-slate-300 dark:border-slate-600 p-1.5 text-slate-700 dark:text-amber-300 shadow-xs transition-colors"
            >
              {isDark ? (
                <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24" aria-hidden="true">
                  <path
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    strokeWidth={2}
                    d="M12 3v1m0 16v1m9-9h-1M4 12H3m15.364 6.364l-.707-.707M6.343 6.343l-.707-.707m12.728 0l-.707.707M6.343 17.657l-.707.707M16 12a4 4 0 11-8 0 4 4 0 018 0z"
                  />
                </svg>
              ) : (
                <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24" aria-hidden="true">
                  <path
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    strokeWidth={2}
                    d="M20.354 15.354A9 9 0 018.646 3.646 9.003 9.003 0 0012 21a9.003 9.003 0 008.354-5.646z"
                  />
                </svg>
              )}
            </button>

            <button
              type="button"
              onClick={() => setIsImportOpen(true)}
              className="inline-flex items-center gap-1.5 rounded-xl bg-white dark:bg-slate-800 hover:bg-slate-50 dark:hover:bg-slate-700 border border-slate-300 dark:border-slate-600 px-3 py-1.5 text-xs font-semibold text-slate-700 dark:text-slate-200 shadow-xs transition-colors"
            >
              <svg className="w-3.5 h-3.5 text-blue-600 dark:text-blue-400" fill="none" stroke="currentColor" viewBox="0 0 24 24" aria-hidden="true">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M4 16v1a3 3 0 003 3h10a3 3 0 003-3v-1m-4-8l-4-4m0 0L8 8m4-4v12" />
              </svg>
              <span>{t('buttons.importFenPgn')}</span>
            </button>

            <button
              type="button"
              onClick={() => setIsSettingsOpen(true)}
              className="inline-flex items-center gap-1.5 rounded-xl bg-blue-600 hover:bg-blue-700 px-3 py-1.5 text-xs font-semibold text-white shadow-xs transition-colors"
            >
              <svg className="w-3.5 h-3.5" fill="none" stroke="currentColor" viewBox="0 0 24 24" aria-hidden="true">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M10.325 4.317c.426-1.756 2.924-1.756 3.35 0a1.724 1.724 0 002.573 1.066c1.543-.94 3.31.826 2.37 2.37a1.724 1.724 0 001.065 2.572c1.756.426 1.756 2.924 0 3.35a1.724 1.724 0 00-1.066 2.573c.94 1.543-.826 3.31-2.37 2.37a1.724 1.724 0 00-2.572 1.065c-.426 1.756-2.924 1.756-3.35 0a1.724 1.724 0 00-2.573-1.066c-1.543.94-3.31-.826-2.37-2.37a1.724 1.724 0 00-1.065-2.572c-1.756-.426-1.756-2.924 0-3.35a1.724 1.724 0 001.066-2.573c-.94-1.543.826-3.31 2.37-2.37.996.608 2.296.07 2.572-1.065z" />
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M15 12a3 3 0 11-6 0 3 3 0 016 0z" />
              </svg>
              <span>{t('buttons.settings')}</span>
            </button>
          </div>
        </div>
      </header>

      {/* 2. Main Workspace */}
      <main className="flex-1 max-w-7xl w-full mx-auto p-4 sm:p-6 space-y-4">
        {/* Global Error Banner */}
        {stockfish.error && (
          <div
            role="alert"
            className="rounded-xl border border-red-200 dark:border-red-800 bg-red-50 dark:bg-red-950/60 px-4 py-2.5 text-xs text-red-800 dark:text-red-200 flex items-center justify-between gap-3"
          >
            <span>{stockfish.error}</span>
            <button
              type="button"
              onClick={() => stockfish.setError(null)}
              aria-label={t('buttons.dismiss')}
              className="text-red-600 dark:text-red-300 hover:text-red-900 dark:hover:text-white font-bold"
            >
              ✕
            </button>
          </div>
        )}

        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          {/* Left Column (7 cols): Board + EvalBar + FEN bar + Quick Controls */}
          <div className="lg:col-span-7 space-y-4">
            <section className="rounded-2xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#1E293B] p-4 sm:p-5 shadow-sm space-y-4">
              {/* Game-Over / Draw Status Banner */}
              {gameOverInfo.isGameOver && (
                <div
                  role="status"
                  data-testid="game-over-banner"
                  className="rounded-xl border border-amber-300 dark:border-amber-600/80 bg-amber-50 dark:bg-amber-950/60 px-4 py-2.5 text-sm font-bold text-amber-900 dark:text-amber-100 flex items-center justify-center gap-2 text-center"
                >
                  <span className="inline-flex h-2.5 w-2.5 rounded-full bg-amber-500" aria-hidden="true" />
                  <span>{gameOverText}</span>
                </div>
              )}

              {/* Board + EvalBar matched in height via flex items-stretch */}
              <div className="flex items-stretch justify-center gap-1 sm:gap-2">
                {aiChat.mode !== 'ai' && (
                  <EvalBar
                    score={stockfish.evalScore}
                    scoreText={stockfish.scoreText}
                    flipped={isBoardFlipped}
                  />
                )}

                <div className="flex-1 flex justify-center items-center">
                  <ChessBoard
                    fen={game.fen}
                    bestMove={showBestMove ? stockfish.bestMoveText : ''}
                    bestMoveUci={showBestMove ? stockfish.bestMoveUci : ''}
                    scoreText={showBestMove ? stockfish.scoreText : ''}
                    orientation={resolvedBoardOrientation}
                    onMove={handleBoardMove}
                    disabled={gameOverInfo.isGameOver}
                  />
                </div>
              </div>

              {/* Compact FEN Copy / Edit Bar */}
              <form onSubmit={handleApplyFenInput} className="space-y-1.5">
                <div className="flex items-center gap-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-[#F8FAFC] dark:bg-slate-900 px-3 py-1.5">
                  <label
                    htmlFor="workspace-fen-input"
                    className="text-[11px] font-bold text-slate-500 dark:text-slate-400 uppercase shrink-0"
                  >
                    {t('panels.fenLabel')}
                  </label>
                  <input
                    id="workspace-fen-input"
                    type="text"
                    value={fenInputValue}
                    onChange={(e) => {
                      setFenDraftState({ baseFen: game.fen, value: e.target.value })
                      setFenError(null)
                    }}
                    className="flex-1 min-w-0 bg-transparent text-xs font-mono text-slate-800 dark:text-slate-100 focus:outline-none"
                  />
                  {isFenDirty && (
                    <button
                      type="submit"
                      className="rounded-lg bg-blue-600 hover:bg-blue-700 px-2.5 py-1 text-[11px] font-semibold text-white shrink-0"
                    >
                      {t('buttons.apply')}
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={handleCopyFen}
                    className="rounded-lg bg-white dark:bg-slate-800 hover:bg-slate-100 dark:hover:bg-slate-700 border border-slate-200 dark:border-slate-600 px-2.5 py-1 text-[11px] font-semibold text-slate-700 dark:text-slate-200 shrink-0 transition-colors"
                  >
                    {copiedFen ? t('buttons.copied') : t('buttons.copy')}
                  </button>
                </div>
                {fenError && (
                  <p role="alert" className="text-xs text-red-600 dark:text-red-400 px-1">
                    {fenError}
                  </p>
                )}
              </form>

              {/* Quick Controls Row */}
              <div className="flex items-center justify-between gap-2 flex-wrap pt-2 border-t border-slate-100 dark:border-slate-700">
                <div className="flex items-center gap-2 flex-wrap">
                  {/* Unified Analyze / Stop Button (hidden in AI mode) */}
                  {aiChat.mode !== 'ai' && (
                    <>
                      <button
                        type="button"
                        data-testid="analyze-stop-button"
                        disabled={!stockfish.isLoading && gameOverInfo.isGameOver}
                        onClick={() => {
                          if (stockfish.isLoading) {
                            stockfish.stopAnalysis()
                          } else {
                            stockfish.analyze(game.fen, game.turn, providerConfig.depth)
                          }
                        }}
                        className={`inline-flex items-center gap-1.5 rounded-xl px-3.5 py-2 text-xs font-semibold text-white shadow-xs transition-colors disabled:opacity-45 ${
                          stockfish.isLoading
                            ? 'bg-red-600 hover:bg-red-700'
                            : 'bg-emerald-600 hover:bg-emerald-700'
                        }`}
                      >
                        {stockfish.isLoading ? (
                          <span>{t('buttons.stop')}</span>
                        ) : (
                          <>
                            <svg className="w-3.5 h-3.5 fill-current" viewBox="0 0 24 24" aria-hidden="true">
                              <path d="M8 5v14l11-7z" />
                            </svg>
                            <span>{t('buttons.analyze')}</span>
                          </>
                        )}
                      </button>

                      {/* Accessible Auto-analyze Toggle */}
                      <label className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-[#F8FAFC] dark:bg-slate-900 px-2.5 py-1.5 text-xs font-medium text-slate-700 dark:text-slate-200 cursor-pointer select-none">
                        <input
                          type="checkbox"
                          checked={providerConfig.autoAnalyze}
                          onChange={(e) => providerConfig.setAutoAnalyze(e.target.checked)}
                          className="rounded border-slate-300 dark:border-slate-600 text-emerald-600 focus:ring-emerald-600"
                        />
                        <span>{t('settings.autoAnalyze')}</span>
                      </label>
                    </>
                  )}

                  {/* Board Orientation Selector + Flip */}
                  <div className="inline-flex items-center gap-1.5">
                    <select
                      aria-label={t('orientation.label')}
                      value={providerConfig.boardOrientation}
                      onChange={(e) => providerConfig.setBoardOrientation(e.target.value)}
                      className="rounded-xl border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-800 px-2.5 py-2 text-xs font-semibold text-slate-700 dark:text-slate-200 focus:border-blue-600 dark:focus:border-blue-400 focus:outline-none"
                    >
                      <option value="auto">{t('orientation.auto')}</option>
                      <option value="front">{t('orientation.front')}</option>
                      <option value="back">{t('orientation.back')}</option>
                    </select>

                    <button
                      type="button"
                      onClick={handleFlipBoard}
                      className="inline-flex items-center gap-1.5 rounded-xl bg-white dark:bg-slate-800 hover:bg-slate-50 dark:hover:bg-slate-700 border border-slate-300 dark:border-slate-600 px-3 py-2 text-xs font-semibold text-slate-700 dark:text-slate-200 transition-colors"
                    >
                      {t('buttons.flip')}
                    </button>
                  </div>

                  {/* Turn White / Black */}
                  <div
                    role="group"
                    aria-label={t('sides.sideToMove')}
                    className="inline-flex items-center rounded-xl bg-[#EDF2F7] dark:bg-slate-900 p-0.5 border border-slate-200 dark:border-slate-700"
                  >
                    <button
                      type="button"
                      aria-pressed={game.turn === 'w'}
                      onClick={() => handleTurnChange('w')}
                      className={`px-2.5 py-1.5 text-xs font-semibold rounded-lg transition-colors ${
                        game.turn === 'w'
                          ? 'bg-white dark:bg-slate-700 text-slate-900 dark:text-white shadow-xs'
                          : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                      }`}
                    >
                      {t('sides.white')}
                    </button>
                    <button
                      type="button"
                      aria-pressed={game.turn === 'b'}
                      onClick={() => handleTurnChange('b')}
                      className={`px-2.5 py-1.5 text-xs font-semibold rounded-lg transition-colors ${
                        game.turn === 'b'
                          ? 'bg-slate-800 dark:bg-slate-600 text-white shadow-xs'
                          : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                      }`}
                    >
                      {t('sides.black')}
                    </button>
                  </div>
                </div>

                {/* Right Action Group: Clear ONLY */}
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={handleClear}
                    className="inline-flex items-center gap-1.5 rounded-xl bg-white dark:bg-slate-800 hover:bg-red-50 dark:hover:bg-red-950/60 border border-red-200 dark:border-red-800 px-3 py-2 text-xs font-semibold text-red-700 dark:text-red-300 transition-colors"
                  >
                    {t('buttons.clear')}
                  </button>
                </div>
              </div>
            </section>
          </div>

          {/* Right Column (5 cols): Mode-specific Analysis & Contextual Chat */}
          <div className="lg:col-span-5 space-y-4">
            {/* Stockfish Multi-PV Panel (Stockfish & Hybrid modes) */}
            {(aiChat.mode === 'stockfish' || aiChat.mode === 'hybrid') && (
              <section
                aria-label={t('panels.stockfishEval')}
                className="rounded-2xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#1E293B] p-4 shadow-sm"
              >
                <div className="flex items-center justify-between pb-3 border-b border-slate-200 dark:border-slate-700 mb-3">
                  <div className="flex items-center gap-2">
                    <span className="h-2 w-2 rounded-full bg-emerald-600 dark:bg-emerald-400" aria-hidden="true" />
                    <h2 className="text-xs font-bold uppercase tracking-wider text-slate-800 dark:text-slate-100">
                      {aiChat.mode === 'hybrid'
                        ? t('panels.stockfishSummary')
                        : t('panels.stockfishEval')}
                    </h2>
                  </div>
                  <div className="flex items-center gap-2">
                    <span className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
                      d{providerConfig.depth}
                    </span>
                    <span
                      data-testid="score-badge"
                      className="rounded-md bg-emerald-50 dark:bg-emerald-950/60 border border-emerald-200 dark:border-emerald-700/70 px-2.5 py-0.5 text-xs font-bold font-mono text-emerald-800 dark:text-emerald-200"
                    >
                      {stockfish.scoreText}
                    </span>
                  </div>
                </div>

                {visibleLines.length === 0 ? (
                  <p className="text-xs text-slate-500 dark:text-slate-400 py-2">
                    {t('panels.stockfishEmpty')}
                  </p>
                ) : (
                  <div className="space-y-2">
                    {visibleLines.map((line, idx) => (
                      <div
                        key={line.rank ?? idx}
                        className="rounded-xl border border-slate-200 dark:border-slate-700 bg-[#F8FAFC] dark:bg-slate-900 p-2.5 font-mono"
                      >
                        <div className="flex items-center justify-between text-xs mb-1">
                          <span className="font-bold text-emerald-700 dark:text-emerald-400">
                            {line.rank || idx + 1}. {line.move}
                          </span>
                          <span className="text-[11px] text-slate-500 dark:text-slate-400">
                            {line.score_text ? `${line.score_text}` : ''}
                            {line.depth ? ` · d${line.depth}` : ''}
                            {line.nps ? ` · ${line.nps}` : ''}
                          </span>
                        </div>
                        <p className="text-xs text-slate-700 dark:text-slate-300 break-words">
                          {line.continuation || line.move}
                        </p>
                      </div>
                    ))}
                  </div>
                )}
              </section>
            )}

            {/* Contextual AI Chat Panel (AI & Hybrid modes) */}
            {(aiChat.mode === 'ai' || aiChat.mode === 'hybrid') && (
              <ContextualChat
                mode={aiChat.mode}
                fen={game.fen}
                messages={aiChat.messages}
                isStreaming={aiChat.isStreaming}
                error={aiChat.error}
                providerMeta={providerConfig.providerMeta}
                apiKey={providerConfig.apiKey}
                activeModel={providerConfig.activeModel}
                onSend={handleSendChat}
                onStop={aiChat.stopStreaming}
                onClear={aiChat.clearChat}
                onOpenSettings={() => setIsSettingsOpen(true)}
              />
            )}

            {/* Clickable Move Log (Stockfish & Hybrid modes) */}
            {(aiChat.mode === 'stockfish' || aiChat.mode === 'hybrid') && (
              <section
                aria-label={t('panels.moveLog')}
                className="rounded-2xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#1E293B] p-4 shadow-sm flex flex-col"
              >
                <div className="flex items-center justify-between pb-3 border-b border-slate-200 dark:border-slate-700 mb-3">
                  <h2 className="text-xs font-bold uppercase tracking-wider text-slate-800 dark:text-slate-100">
                    {t('panels.moveLog')}
                  </h2>
                  <span className="text-xs font-mono text-slate-500 dark:text-slate-400">
                    {t('panels.ply')}:{' '}
                    <strong className="text-slate-900 dark:text-slate-100">
                      {game.historyIndex}/{game.historyMoves.length}
                    </strong>
                  </span>
                </div>

                <div className="min-h-[72px] max-h-[160px] overflow-y-auto font-mono text-xs space-y-1 pr-1">
                  {game.historyMoves.length === 0 ? (
                    <p className="text-slate-400 dark:text-slate-500 italic py-2">
                      {t('panels.noMoves')}
                    </p>
                  ) : (
                    Array.from({ length: Math.ceil(game.historyMoves.length / 2) }).map((_, i) => {
                      const whitePly = i * 2 + 1
                      const blackPly = i * 2 + 2
                      const whiteMove = game.historyMoves[i * 2]
                      const blackMove = game.historyMoves[i * 2 + 1]
                      return (
                        <div
                          key={i}
                          className="grid grid-cols-12 items-center gap-1 py-0.5 border-b border-slate-100 dark:border-slate-800"
                        >
                          <span className="col-span-2 text-slate-400 dark:text-slate-500 font-semibold">
                            {i + 1}.
                          </span>
                          <button
                            type="button"
                            onClick={() => handleGoToMove(whitePly)}
                            className={`col-span-5 text-left px-2 py-0.5 rounded-md transition-colors ${
                              game.historyIndex === whitePly
                                ? 'bg-blue-600 text-white font-bold'
                                : 'text-slate-800 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-700'
                            }`}
                          >
                            {whiteMove}
                          </button>
                          {blackMove ? (
                            <button
                              type="button"
                              onClick={() => handleGoToMove(blackPly)}
                              className={`col-span-5 text-left px-2 py-0.5 rounded-md transition-colors ${
                                game.historyIndex === blackPly
                                  ? 'bg-blue-600 text-white font-bold'
                                  : 'text-slate-800 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-700'
                              }`}
                            >
                              {blackMove}
                            </button>
                          ) : (
                            <span className="col-span-5 px-2 text-slate-300 dark:text-slate-600">
                              ...
                            </span>
                          )}
                        </div>
                      )
                    })
                  )}
                </div>

                {/* Navigation Controls: |< < > >| */}
                <div className="flex items-center justify-center gap-3 pt-3 mt-3 border-t border-slate-200 dark:border-slate-700">
                  <button
                    type="button"
                    onClick={() => handleGoToMove(0)}
                    disabled={game.historyIndex === 0}
                    title={t('buttons.firstMove')}
                    aria-label={t('buttons.firstMove')}
                    className="px-2.5 py-1 rounded-lg border border-slate-200 dark:border-slate-600 bg-[#F8FAFC] dark:bg-slate-900 hover:bg-slate-100 dark:hover:bg-slate-700 disabled:opacity-35 text-xs font-bold text-slate-700 dark:text-slate-200 transition-colors"
                  >
                    |&lt;
                  </button>
                  <button
                    type="button"
                    onClick={() => handleGoToMove(game.historyIndex - 1)}
                    disabled={game.historyIndex === 0}
                    title={t('buttons.prevMove')}
                    aria-label={t('buttons.prevMove')}
                    className="px-2.5 py-1 rounded-lg border border-slate-200 dark:border-slate-600 bg-[#F8FAFC] dark:bg-slate-900 hover:bg-slate-100 dark:hover:bg-slate-700 disabled:opacity-35 text-xs font-bold text-slate-700 dark:text-slate-200 transition-colors"
                  >
                    &lt;
                  </button>
                  <button
                    type="button"
                    onClick={() => handleGoToMove(game.historyIndex + 1)}
                    disabled={game.historyIndex >= game.historyFens.length - 1}
                    title={t('buttons.nextMove')}
                    aria-label={t('buttons.nextMove')}
                    className="px-2.5 py-1 rounded-lg border border-slate-200 dark:border-slate-600 bg-[#F8FAFC] dark:bg-slate-900 hover:bg-slate-100 dark:hover:bg-slate-700 disabled:opacity-35 text-xs font-bold text-slate-700 dark:text-slate-200 transition-colors"
                  >
                    &gt;
                  </button>
                  <button
                    type="button"
                    onClick={() => handleGoToMove(game.historyFens.length - 1)}
                    disabled={game.historyIndex >= game.historyFens.length - 1}
                    title={t('buttons.lastMove')}
                    aria-label={t('buttons.lastMove')}
                    className="px-2.5 py-1 rounded-lg border border-slate-200 dark:border-slate-600 bg-[#F8FAFC] dark:bg-slate-900 hover:bg-slate-100 dark:hover:bg-slate-700 disabled:opacity-35 text-xs font-bold text-slate-700 dark:text-slate-200 transition-colors"
                  >
                    &gt;|
                  </button>
                </div>
              </section>
            )}
          </div>
        </div>
      </main>

      {/* Import FEN/PGN Modal */}
      <ImportModal
        isOpen={isImportOpen}
        onClose={() => setIsImportOpen(false)}
        onImport={handleImport}
      />

      {/* Advanced Settings Slide-Over Drawer */}
      <AdvancedSettingsDrawer
        isOpen={isSettingsOpen}
        onClose={() => setIsSettingsOpen(false)}
        providerConfig={providerConfig}
      />
    </div>
  )
}

export default function App() {
  const ctx = useI18n()
  if (ctx.isProvided) {
    return <AppContent />
  }
  return (
    <I18nProvider>
      <AppContent />
    </I18nProvider>
  )
}
