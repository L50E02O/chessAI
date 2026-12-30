import { useMemo, useState } from 'react'
import ChessBoard from './components/ChessBoard'
import EvalBar from './components/EvalBar'
import ImportModal from './components/ImportModal'
import UploadImage from './components/UploadImage'
import ModeSelector from './components/ModeSelector'
import ContextualChat from './components/ContextualChat'
import AdvancedSettingsDrawer from './components/AdvancedSettingsDrawer'
import { useChessGame } from './hooks/useChessGame'
import { useStockfishAnalysis } from './hooks/useStockfishAnalysis'
import { useProviderConfig } from './hooks/useProviderConfig'
import { useAiChat } from './hooks/useAiChat'
import { clearContext } from './services/api'
import { START_FEN } from './lib/chess'

export default function App() {
  const game = useChessGame(START_FEN)
  const stockfish = useStockfishAnalysis()
  const providerConfig = useProviderConfig('openai')
  const aiChat = useAiChat(game.fen)

  // UI state
  const [ocrOrientation, setOcrOrientation] = useState('auto')
  const [showOcrPanel, setShowOcrPanel] = useState(false)
  const [overlayImage, setOverlayImage] = useState(null)
  const [isImportOpen, setIsImportOpen] = useState(false)
  const [isSettingsOpen, setIsSettingsOpen] = useState(false)
  const [copiedFen, setCopiedFen] = useState(false)
  const [fenDraftState, setFenDraftState] = useState({ baseFen: game.fen, value: game.fen })
  const [fenError, setFenError] = useState(null)

  const fenInputValue =
    fenDraftState.baseFen === game.fen ? fenDraftState.value : game.fen
  const isFenDirty = fenInputValue.trim() !== game.fen.trim()

  const resolvedBoardOrientation = game.flipped ? 'back' : 'front'
  const isAnyModalOpen = isImportOpen || isSettingsOpen

  const stockfishContext = useMemo(() => {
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
    game.fen,
    providerConfig.depth,
    stockfish.bestMoveText,
    stockfish.bestMoveUci,
    stockfish.evalScore,
    stockfish.lastAnalyzedFen,
    stockfish.lines,
    stockfish.scoreText,
  ])

  const triggerEngineIfNeeded = (targetFen, targetTurn) => {
    if (aiChat.mode === 'stockfish' || aiChat.mode === 'hybrid') {
      stockfish.analyze(targetFen, targetTurn, providerConfig.depth)
    }
  }

  const handleBoardMove = (from, to, promotion = 'q') => {
    const result = game.makeMove(from, to, promotion)
    if (result) {
      setOverlayImage(null)
      setFenError(null)
      triggerEngineIfNeeded(result.fen, result.turn)
    }
  }

  const handleGoToMove = (index) => {
    const result = game.goToMove(index)
    if (result) {
      setOverlayImage(null)
      setFenError(null)
      triggerEngineIfNeeded(result.fen, result.turn)
    }
  }

  const handleImport = (parsed) => {
    try {
      const result = game.importPosition(parsed)
      setOverlayImage(null)
      setFenError(null)
      triggerEngineIfNeeded(result.fen, result.turn)
    } catch (err) {
      stockfish.setError(`Failed to import position: ${err.message}`)
    }
  }

  const handleTurnChange = (color) => {
    try {
      const nextFen = game.setTurn(color)
      setOverlayImage(null)
      setFenError(null)
      triggerEngineIfNeeded(nextFen, color)
    } catch (err) {
      stockfish.setError(err.message)
    }
  }

  const handleApplyFenInput = (e) => {
    e.preventDefault()
    try {
      const validation = game.loadFen(fenInputValue)
      setFenError(null)
      setOverlayImage(null)
      const nextTurn = validation.fen.split(' ')[1] || 'w'
      triggerEngineIfNeeded(validation.fen, nextTurn)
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

  const handleClear = async () => {
    game.reset()
    stockfish.resetAnalysis()
    setOverlayImage(null)
    setFenError(null)
    await clearContext().catch(() => {})
  }

  const handleExportPgn = () => {
    if (overlayImage) {
      const link = document.createElement('a')
      link.href = `data:image/png;base64,${overlayImage}`
      link.download = 'chessai-board-analysis.png'
      link.click()
      return
    }
    const pgnData = game.exportPgn()
    const blob = new Blob([pgnData], { type: 'text/plain;charset=utf-8' })
    const link = document.createElement('a')
    link.href = URL.createObjectURL(blob)
    link.download = 'chessai-game.pgn'
    link.click()
  }

  const handleOcrResult = (data) => {
    if (!data || data.error) {
      handleOcrError(data?.error || 'OCR failed to recognize board')
      return
    }
    if (data.fen) {
      try {
        game.loadFen(data.fen)
        setFenError(null)
      } catch {
        // ignore invalid OCR FEN
      }
    }
    if (data.overlay_image_base64) {
      setOverlayImage(data.overlay_image_base64)
    }
    stockfish.applyExternalResult(data)
  }

  const handleOcrError = (errorMsg) => {
    stockfish.resetAnalysis()
    setOverlayImage(null)
    stockfish.setError(errorMsg)
    stockfish.setStatus('OCR error')
  }

  const handleSendChat = (promptText) => {
    aiChat.sendMessage(promptText, {
      provider: providerConfig.provider,
      apiKey: providerConfig.apiKey,
      baseUrl: providerConfig.baseUrl,
      model: providerConfig.activeModel,
      temperature: providerConfig.temperature,
      fen: game.fen,
      stockfishContext: aiChat.mode === 'hybrid' ? stockfishContext : null,
      mode: aiChat.mode,
    })
  }

  const visibleLines = stockfish.lines.slice(0, 3)

  return (
    <div className="min-h-screen bg-[#F8FAFC] text-[#0F172A] flex flex-col">
      {/* 1. Clean Header */}
      <header className="sticky top-0 z-30 bg-white/95 backdrop-blur-xs border-b border-slate-200 px-4 sm:px-6 py-3">
        <div className="max-w-7xl mx-auto flex items-center justify-between gap-3 flex-wrap">
          {/* Brand + Engine Badge */}
          <div className="flex items-center gap-3 flex-wrap">
            <div className="flex items-center gap-2">
              <div className="w-8 h-8 rounded-xl bg-blue-600 text-white flex items-center justify-center shadow-xs">
                <svg className="w-4 h-4" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
                  <path d="M19 3H5c-1.1 0-2 .9-2 2v14c0 1.1.9 2 2 2h14c1.1 0 2-.9 2-2V5c0-1.1-.9-2-2-2zM9 19H5v-4h4v4zm0-6H5V9h4v4zm0-6H5V5h4v2zm6 12h-4v-4h4v4zm0-6h-4V9h4v4zm0-6h-4V5h4v2zm6 12h-4v-4h4v4zm0-6h-4V9h4v4zm0-6h-4V5h4v2z" />
                </svg>
              </div>
              <h1 className="text-base sm:text-lg font-extrabold tracking-tight text-slate-900">
                ChessAI
              </h1>
            </div>

            {/* Real Stockfish Engine Badge */}
            <div className="inline-flex items-center gap-1.5 rounded-full bg-emerald-50 border border-emerald-200 px-2.5 py-1 text-xs font-semibold text-emerald-800">
              <span
                className={`h-2 w-2 rounded-full ${
                  stockfish.isLoading ? 'bg-amber-500 animate-pulse' : 'bg-emerald-600'
                }`}
                aria-hidden="true"
              />
              <span>{stockfish.engineName || 'Stockfish'}</span>
            </div>

            {/* Status Pill */}
            <span className="hidden sm:inline-flex items-center rounded-full bg-[#EDF2F7] px-2.5 py-1 text-[11px] font-medium text-slate-600">
              {stockfish.status}
            </span>
          </div>

          {/* Center: ModeSelector */}
          <ModeSelector mode={aiChat.mode} onChange={aiChat.setMode} />

          {/* Right: Import + Settings */}
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => setIsImportOpen(true)}
              className="inline-flex items-center gap-1.5 rounded-xl bg-white hover:bg-slate-50 border border-slate-300 px-3 py-1.5 text-xs font-semibold text-slate-700 shadow-xs transition-colors"
            >
              <svg className="w-3.5 h-3.5 text-blue-600" fill="none" stroke="currentColor" viewBox="0 0 24 24" aria-hidden="true">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M4 16v1a3 3 0 003 3h10a3 3 0 003-3v-1m-4-8l-4-4m0 0L8 8m4-4v12" />
              </svg>
              <span>Import FEN / PGN</span>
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
              <span>Settings</span>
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
            className="rounded-xl border border-red-200 bg-red-50 px-4 py-2.5 text-xs text-red-800 flex items-center justify-between gap-3"
          >
            <span>{stockfish.error}</span>
            <button
              type="button"
              onClick={() => stockfish.setError(null)}
              aria-label="Dismiss error"
              className="text-red-600 hover:text-red-900 font-bold"
            >
              ✕
            </button>
          </div>
        )}

        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          {/* Left Column (7 cols): Board + EvalBar + FEN bar + Quick Controls */}
          <div className="lg:col-span-7 space-y-4">
            <section className="rounded-2xl border border-slate-200 bg-white p-4 sm:p-5 shadow-sm space-y-4">
              {/* Board + EvalBar matched in height via flex items-stretch */}
              <div className="flex items-stretch justify-center gap-1 sm:gap-2">
                <EvalBar
                  score={stockfish.evalScore}
                  scoreText={stockfish.scoreText}
                  flipped={game.flipped}
                />

                <div className="flex-1 flex justify-center items-center">
                  {overlayImage ? (
                    <div className="relative w-full max-w-[500px] aspect-square rounded-2xl overflow-hidden border border-slate-300 bg-slate-100">
                      <img
                        src={`data:image/png;base64,${overlayImage}`}
                        alt="OCR analyzed chess board"
                        className="w-full h-full object-contain"
                      />
                      <button
                        type="button"
                        onClick={() => setOverlayImage(null)}
                        className="absolute top-2.5 right-2.5 px-3 py-1.5 rounded-lg bg-white/95 border border-slate-300 text-xs font-semibold text-slate-800 shadow-sm hover:bg-slate-50"
                      >
                        Show Interactive Board
                      </button>
                    </div>
                  ) : (
                    <ChessBoard
                      fen={game.fen}
                      bestMove={stockfish.bestMoveText}
                      bestMoveUci={stockfish.bestMoveUci}
                      scoreText={stockfish.scoreText}
                      orientation={resolvedBoardOrientation}
                      onMove={handleBoardMove}
                    />
                  )}
                </div>
              </div>

              {/* Compact FEN Copy / Edit Bar */}
              <form onSubmit={handleApplyFenInput} className="space-y-1.5">
                <div className="flex items-center gap-2 rounded-xl border border-slate-200 bg-[#F8FAFC] px-3 py-1.5">
                  <label htmlFor="workspace-fen-input" className="text-[11px] font-bold text-slate-500 uppercase shrink-0">
                    FEN
                  </label>
                  <input
                    id="workspace-fen-input"
                    type="text"
                    value={fenInputValue}
                    onChange={(e) => {
                      setFenDraftState({ baseFen: game.fen, value: e.target.value })
                      setFenError(null)
                    }}
                    className="flex-1 min-w-0 bg-transparent text-xs font-mono text-slate-800 focus:outline-none"
                  />
                  {isFenDirty && (
                    <button
                      type="submit"
                      className="rounded-lg bg-blue-600 hover:bg-blue-700 px-2.5 py-1 text-[11px] font-semibold text-white shrink-0"
                    >
                      Apply
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={handleCopyFen}
                    className="rounded-lg bg-white hover:bg-slate-100 border border-slate-200 px-2.5 py-1 text-[11px] font-semibold text-slate-700 shrink-0 transition-colors"
                  >
                    {copiedFen ? 'Copied!' : 'Copy'}
                  </button>
                </div>
                {fenError && (
                  <p role="alert" className="text-xs text-red-600 px-1">
                    {fenError}
                  </p>
                )}
              </form>

              {/* Quick Controls Row */}
              <div className="flex items-center justify-between gap-2 flex-wrap pt-1 border-t border-slate-100">
                <div className="flex items-center gap-2 flex-wrap">
                  {stockfish.isLoading ? (
                    <button
                      type="button"
                      onClick={stockfish.cancel}
                      className="inline-flex items-center gap-1.5 rounded-xl bg-red-600 hover:bg-red-700 px-3.5 py-2 text-xs font-semibold text-white shadow-xs transition-colors"
                    >
                      Stop
                    </button>
                  ) : (
                    <button
                      type="button"
                      onClick={() => stockfish.analyze(game.fen, game.turn, providerConfig.depth)}
                      className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 px-3.5 py-2 text-xs font-semibold text-white shadow-xs transition-colors"
                    >
                      <svg className="w-3.5 h-3.5 fill-current" viewBox="0 0 24 24" aria-hidden="true">
                        <path d="M8 5v14l11-7z" />
                      </svg>
                      <span>Analyze</span>
                    </button>
                  )}

                  <button
                    type="button"
                    onClick={game.toggleFlip}
                    className="inline-flex items-center gap-1.5 rounded-xl bg-white hover:bg-slate-50 border border-slate-300 px-3 py-2 text-xs font-semibold text-slate-700 transition-colors"
                  >
                    Flip
                  </button>

                  {/* Turn White / Black */}
                  <div
                    role="group"
                    aria-label="Side to move"
                    className="inline-flex items-center rounded-xl bg-[#EDF2F7] p-0.5 border border-slate-200"
                  >
                    <button
                      type="button"
                      aria-pressed={game.turn === 'w'}
                      onClick={() => handleTurnChange('w')}
                      className={`px-2.5 py-1.5 text-xs font-semibold rounded-lg transition-colors ${
                        game.turn === 'w'
                          ? 'bg-white text-slate-900 shadow-xs'
                          : 'text-slate-600 hover:text-slate-900'
                      }`}
                    >
                      White
                    </button>
                    <button
                      type="button"
                      aria-pressed={game.turn === 'b'}
                      onClick={() => handleTurnChange('b')}
                      className={`px-2.5 py-1.5 text-xs font-semibold rounded-lg transition-colors ${
                        game.turn === 'b'
                          ? 'bg-slate-800 text-white shadow-xs'
                          : 'text-slate-600 hover:text-slate-900'
                      }`}
                    >
                      Black
                    </button>
                  </div>
                </div>

                <div className="flex items-center gap-2 flex-wrap">
                  <button
                    type="button"
                    aria-expanded={showOcrPanel}
                    onClick={() => setShowOcrPanel((prev) => !prev)}
                    className={`inline-flex items-center gap-1.5 rounded-xl border px-3 py-2 text-xs font-semibold transition-colors ${
                      showOcrPanel
                        ? 'bg-blue-50 border-blue-300 text-blue-700'
                        : 'bg-white border-slate-300 text-slate-700 hover:bg-slate-50'
                    }`}
                  >
                    OCR Upload
                  </button>

                  <button
                    type="button"
                    onClick={handleExportPgn}
                    className="inline-flex items-center gap-1.5 rounded-xl bg-white hover:bg-slate-50 border border-slate-300 px-3 py-2 text-xs font-semibold text-slate-700 transition-colors"
                  >
                    Export PGN
                  </button>

                  <button
                    type="button"
                    onClick={handleClear}
                    className="inline-flex items-center gap-1.5 rounded-xl bg-white hover:bg-red-50 border border-red-200 px-3 py-2 text-xs font-semibold text-red-700 transition-colors"
                  >
                    Clear
                  </button>
                </div>
              </div>

              {/* Collapsible OCR Upload Panel */}
              {showOcrPanel && (
                <div className="pt-3 border-t border-slate-200">
                  <UploadImage
                    onResult={handleOcrResult}
                    onError={handleOcrError}
                    setStatus={stockfish.setStatus}
                    ocrOrientation={ocrOrientation}
                    onOrientationChange={setOcrOrientation}
                    turn={game.turn}
                    depth={providerConfig.depth}
                    isModalOpen={isAnyModalOpen}
                  />
                </div>
              )}
            </section>
          </div>

          {/* Right Column (5 cols): Mode-specific Analysis & Contextual Chat */}
          <div className="lg:col-span-5 space-y-4">
            {/* Stockfish Multi-PV Panel (Stockfish & Hybrid modes) */}
            {(aiChat.mode === 'stockfish' || aiChat.mode === 'hybrid') && (
              <section
                aria-label="Stockfish Evaluation"
                className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm"
              >
                <div className="flex items-center justify-between pb-3 border-b border-slate-200 mb-3">
                  <div className="flex items-center gap-2">
                    <span className="h-2 w-2 rounded-full bg-emerald-600" aria-hidden="true" />
                    <h2 className="text-xs font-bold uppercase tracking-wider text-slate-800">
                      {aiChat.mode === 'hybrid' ? 'Stockfish Summary' : 'Stockfish Evaluation'}
                    </h2>
                  </div>
                  <div className="flex items-center gap-2">
                    <span className="text-[11px] font-medium text-slate-500">
                      d{providerConfig.depth}
                    </span>
                    <span
                      data-testid="score-badge"
                      className="rounded-md bg-emerald-50 border border-emerald-200 px-2.5 py-0.5 text-xs font-bold font-mono text-emerald-800"
                    >
                      {stockfish.scoreText}
                    </span>
                  </div>
                </div>

                {visibleLines.length === 0 ? (
                  <p className="text-xs text-slate-500 py-2">
                    Click <strong className="text-slate-700">Analyze</strong> or make a move to view top Stockfish lines.
                  </p>
                ) : (
                  <div className="space-y-2">
                    {visibleLines.map((line, idx) => (
                      <div
                        key={line.rank ?? idx}
                        className="rounded-xl border border-slate-200 bg-[#F8FAFC] p-2.5 font-mono"
                      >
                        <div className="flex items-center justify-between text-xs mb-1">
                          <span className="font-bold text-emerald-700">
                            {line.rank || idx + 1}. {line.move}
                          </span>
                          <span className="text-[11px] text-slate-500">
                            {line.score_text ? `${line.score_text}` : ''}
                            {line.depth ? ` · d${line.depth}` : ''}
                            {line.nps ? ` · ${line.nps}` : ''}
                          </span>
                        </div>
                        <p className="text-xs text-slate-700 break-words">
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
                aria-label="Move Log"
                className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm flex flex-col"
              >
                <div className="flex items-center justify-between pb-3 border-b border-slate-200 mb-3">
                  <h2 className="text-xs font-bold uppercase tracking-wider text-slate-800">
                    Move Log (PGN)
                  </h2>
                  <span className="text-xs font-mono text-slate-500">
                    Ply:{' '}
                    <strong className="text-slate-900">
                      {game.historyIndex}/{game.historyMoves.length}
                    </strong>
                  </span>
                </div>

                <div className="min-h-[72px] max-h-[160px] overflow-y-auto font-mono text-xs space-y-1 pr-1">
                  {game.historyMoves.length === 0 ? (
                    <p className="text-slate-400 italic py-2">No moves recorded yet</p>
                  ) : (
                    Array.from({ length: Math.ceil(game.historyMoves.length / 2) }).map((_, i) => {
                      const whitePly = i * 2 + 1
                      const blackPly = i * 2 + 2
                      const whiteMove = game.historyMoves[i * 2]
                      const blackMove = game.historyMoves[i * 2 + 1]
                      return (
                        <div
                          key={i}
                          className="grid grid-cols-12 items-center gap-1 py-0.5 border-b border-slate-100"
                        >
                          <span className="col-span-2 text-slate-400 font-semibold">
                            {i + 1}.
                          </span>
                          <button
                            type="button"
                            onClick={() => handleGoToMove(whitePly)}
                            className={`col-span-5 text-left px-2 py-0.5 rounded-md transition-colors ${
                              game.historyIndex === whitePly
                                ? 'bg-blue-600 text-white font-bold'
                                : 'text-slate-800 hover:bg-slate-100'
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
                                  : 'text-slate-800 hover:bg-slate-100'
                              }`}
                            >
                              {blackMove}
                            </button>
                          ) : (
                            <span className="col-span-5 px-2 text-slate-300">...</span>
                          )}
                        </div>
                      )
                    })
                  )}
                </div>

                {/* Navigation Controls: |< < > >| */}
                <div className="flex items-center justify-center gap-3 pt-3 mt-3 border-t border-slate-200">
                  <button
                    type="button"
                    onClick={() => handleGoToMove(0)}
                    disabled={game.historyIndex === 0}
                    title="First move"
                    aria-label="First move"
                    className="px-2.5 py-1 rounded-lg border border-slate-200 bg-[#F8FAFC] hover:bg-slate-100 disabled:opacity-35 text-xs font-bold text-slate-700 transition-colors"
                  >
                    |&lt;
                  </button>
                  <button
                    type="button"
                    onClick={() => handleGoToMove(game.historyIndex - 1)}
                    disabled={game.historyIndex === 0}
                    title="Previous move"
                    aria-label="Previous move"
                    className="px-2.5 py-1 rounded-lg border border-slate-200 bg-[#F8FAFC] hover:bg-slate-100 disabled:opacity-35 text-xs font-bold text-slate-700 transition-colors"
                  >
                    &lt;
                  </button>
                  <button
                    type="button"
                    onClick={() => handleGoToMove(game.historyIndex + 1)}
                    disabled={game.historyIndex >= game.historyFens.length - 1}
                    title="Next move"
                    aria-label="Next move"
                    className="px-2.5 py-1 rounded-lg border border-slate-200 bg-[#F8FAFC] hover:bg-slate-100 disabled:opacity-35 text-xs font-bold text-slate-700 transition-colors"
                  >
                    &gt;
                  </button>
                  <button
                    type="button"
                    onClick={() => handleGoToMove(game.historyFens.length - 1)}
                    disabled={game.historyIndex >= game.historyFens.length - 1}
                    title="Last move"
                    aria-label="Last move"
                    className="px-2.5 py-1 rounded-lg border border-slate-200 bg-[#F8FAFC] hover:bg-slate-100 disabled:opacity-35 text-xs font-bold text-slate-700 transition-colors"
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
