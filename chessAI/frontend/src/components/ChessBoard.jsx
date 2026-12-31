import { useEffect, useMemo, useState } from 'react'
import { Chess } from 'chess.js'
import { ChessPiece } from './ChessPiece'
import { useI18n } from '../i18n/I18nContext'

const FILES = ['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h']
const RANKS = ['8', '7', '6', '5', '4', '3', '2', '1']

const PIECE_NAMES = {
  p: 'pawn',
  n: 'knight',
  b: 'bishop',
  r: 'rook',
  q: 'queen',
  k: 'king',
}

const PROMOTION_OPTIONS = [
  { code: 'q', label: 'Queen' },
  { code: 'r', label: 'Rook' },
  { code: 'b', label: 'Bishop' },
  { code: 'n', label: 'Knight' },
]

function getSquareAriaLabel(square, piece) {
  if (!piece) return `Square ${square}, empty`
  const color = piece === piece.toUpperCase() ? 'white' : 'black'
  const name = PIECE_NAMES[piece.toLowerCase()] || 'piece'
  return `Square ${square}, ${color} ${name}`
}

function isFriendlyPiece(piece, activeTurn) {
  if (!piece) return false
  const isWhite = piece === piece.toUpperCase()
  return activeTurn === 'w' ? isWhite : !isWhite
}

export default function ChessBoard({
  fen,
  bestMove,
  bestMoveUci,
  scoreText,
  orientation = 'front',
  onMove,
  interactive = true,
  disabled = false,
}) {
  const { t } = useI18n()
  const canInteract = interactive && !disabled
  const effectiveFen = fen || 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1'

  // Key selection & promotion state to current FEN so external FEN changes automatically reset them
  const [selectionState, setSelectionState] = useState({
    fen: effectiveFen,
    square: null,
    promotion: null,
  })

  const selectedSquare =
    canInteract && selectionState.fen === effectiveFen ? selectionState.square : null
  const pendingPromotion =
    canInteract && selectionState.fen === effectiveFen ? selectionState.promotion : null

  const setSelectedSquare = (square) => {
    setSelectionState({ fen: effectiveFen, square, promotion: null })
  }

  const setPendingPromotion = (promotion) => {
    setSelectionState((prev) => ({
      fen: effectiveFen,
      square: prev.fen === effectiveFen ? prev.square : null,
      promotion,
    }))
  }

  useEffect(() => {
    if (!pendingPromotion) return
    const handleKeyDown = (e) => {
      if (e.key === 'Escape') {
        setSelectionState({ fen: effectiveFen, square: null, promotion: null })
      }
    }
    document.addEventListener('keydown', handleKeyDown)
    return () => document.removeEventListener('keydown', handleKeyDown)
  }, [pendingPromotion, effectiveFen])

  const chessInstance = useMemo(() => {
    try {
      return new Chess(effectiveFen)
    } catch {
      return null
    }
  }, [effectiveFen])

  const fenParts = effectiveFen.split(' ')
  const activeTurn = chessInstance ? chessInstance.turn() : fenParts[1] || 'w'

  const grid = useMemo(() => {
    const placement = effectiveFen.split(' ')[0]
    const parsedGrid = []
    const rows = placement.split('/')
    for (let r = 0; r < 8; r++) {
      const row = []
      const rowStr = rows[r] || '8'
      for (let i = 0; i < rowStr.length; i++) {
        const char = rowStr[i]
        if (char >= '1' && char <= '8') {
          const count = parseInt(char, 10)
          for (let c = 0; c < count; c++) row.push(null)
        } else {
          row.push(char)
        }
      }
      parsedGrid.push(row)
    }
    return parsedGrid
  }, [effectiveFen])

  // Map legal destination squares for the currently selected square
  const legalTargetsMap = useMemo(() => {
    const map = new Map()
    if (!canInteract || !chessInstance || !selectedSquare) return map
    try {
      const moves = chessInstance.moves({ square: selectedSquare, verbose: true })
      for (const m of moves) {
        const list = map.get(m.to) || []
        list.push(m)
        map.set(m.to, list)
      }
    } catch {
      // ignore invalid square
    }
    return map
  }, [canInteract, chessInstance, selectedSquare])

  // Parse best move UCI (e.g. "g1f3", "e2e4")
  let moveFrom = null
  let moveTo = null
  if (bestMoveUci && bestMoveUci.length >= 4) {
    moveFrom = bestMoveUci.slice(0, 2).toLowerCase()
    moveTo = bestMoveUci.slice(2, 4).toLowerCase()
  }

  const isFlipped = orientation === 'back'
  const displayRanks = isFlipped ? [...RANKS].reverse() : RANKS
  const displayFiles = isFlipped ? [...FILES].reverse() : FILES

  const getSquareCoord = (squareStr) => {
    if (!squareStr || squareStr.length < 2) return null
    const f = squareStr[0].toLowerCase()
    const r = squareStr[1]
    const fileIdx = displayFiles.indexOf(f)
    const rankIdx = displayRanks.indexOf(r)
    if (fileIdx === -1 || rankIdx === -1) return null
    return {
      x: (fileIdx + 0.5) * 12.5,
      y: (rankIdx + 0.5) * 12.5,
    }
  }

  const handleSquareClick = (squareKey, piece) => {
    if (!canInteract) return

    if (selectedSquare) {
      if (selectedSquare === squareKey) {
        setSelectedSquare(null)
        return
      }

      if (chessInstance) {
        const candidateMoves = legalTargetsMap.get(squareKey)
        if (candidateMoves && candidateMoves.length > 0) {
          const isPromotion = candidateMoves.some((m) => Boolean(m.promotion))
          if (isPromotion) {
            setPendingPromotion({
              from: selectedSquare,
              to: squareKey,
              color: activeTurn,
            })
            return
          }
          if (onMove) {
            onMove(selectedSquare, squareKey)
          }
          setSelectedSquare(null)
          return
        }

        // Smoothly switch selection when clicking another friendly piece
        if (piece && isFriendlyPiece(piece, activeTurn)) {
          setSelectedSquare(squareKey)
          return
        }

        // Clicked an empty or illegal square -> clear selection
        setSelectedSquare(null)
        return
      }

      // Fallback when FEN couldn't be parsed by chess.js
      if (onMove) {
        onMove(selectedSquare, squareKey)
      }
      setSelectedSquare(null)
    } else if (piece) {
      if (!chessInstance || isFriendlyPiece(piece, activeTurn)) {
        setSelectedSquare(squareKey)
      }
    }
  }

  const handleChoosePromotion = (promoCode) => {
    if (!pendingPromotion) return
    const { from, to } = pendingPromotion
    setSelectionState({ fen: effectiveFen, square: null, promotion: null })
    if (onMove) {
      onMove(from, to, promoCode)
    }
  }

  const fromCoords = moveFrom ? getSquareCoord(moveFrom) : null
  const toCoords = moveTo ? getSquareCoord(moveTo) : null

  // Arrow geometry: curve ONLY for true knight L-moves, straight for all orthogonals & diagonals
  let arrowSvg = null
  if (fromCoords && toCoords && moveFrom && moveTo) {
    const dxFile = Math.abs(FILES.indexOf(moveTo[0]) - FILES.indexOf(moveFrom[0]))
    const dyRank = Math.abs(parseInt(moveTo[1], 10) - parseInt(moveFrom[1], 10))
    const isKnightMove = (dxFile === 1 && dyRank === 2) || (dxFile === 2 && dyRank === 1)

    const dx = toCoords.x - fromCoords.x
    const dy = toCoords.y - fromCoords.y

    let pathD = `M ${fromCoords.x} ${fromCoords.y} L ${toCoords.x} ${toCoords.y}`
    if (isKnightMove) {
      const cx = (fromCoords.x + toCoords.x) / 2 + (dy > 0 ? -6 : 6)
      const cy = (fromCoords.y + toCoords.y) / 2 + (dx > 0 ? 6 : -6)
      pathD = `M ${fromCoords.x} ${fromCoords.y} Q ${cx} ${cy} ${toCoords.x} ${toCoords.y}`
    }

    arrowSvg = (
      <svg
        className="absolute inset-0 w-full h-full pointer-events-none z-20"
        viewBox="0 0 100 100"
        preserveAspectRatio="none"
        aria-hidden="true"
      >
        <defs>
          <marker
            id="chessai-arrowhead"
            markerWidth="4"
            markerHeight="4"
            refX="3"
            refY="2"
            orient="auto"
          >
            <polygon points="0 0, 4 2, 0 4" fill="#10B981" />
          </marker>
        </defs>

        <path
          data-testid="best-move-arrow"
          data-arrow-type={isKnightMove ? 'curved' : 'straight'}
          d={pathD}
          fill="none"
          stroke="#10B981"
          strokeOpacity="0.9"
          strokeWidth="2"
          strokeLinecap="round"
          markerEnd="url(#chessai-arrowhead)"
        />
      </svg>
    )
  }

  return (
    <div className="w-full max-w-[500px] flex flex-col gap-2">
      {/* Best Move Badge rendered cleanly ABOVE the board (never overlapping squares) */}
      {bestMove && (
        <div
          data-testid="best-move-banner"
          className="flex items-center justify-between gap-2 px-3 py-1.5 rounded-xl bg-emerald-50 dark:bg-emerald-950/60 border border-emerald-200 dark:border-emerald-700/70 text-xs"
        >
          <div className="flex items-center gap-2">
            <span className="inline-flex h-2 w-2 rounded-full bg-emerald-600 dark:bg-emerald-400" aria-hidden="true" />
            <span className="font-semibold text-emerald-900 dark:text-emerald-100">
              {t('board.bestMove')}{' '}
              <span className="font-mono font-bold text-emerald-700 dark:text-emerald-300">{bestMove}</span>
            </span>
          </div>
          {scoreText && (
            <span className="font-mono font-semibold text-emerald-700 dark:text-emerald-300">{scoreText}</span>
          )}
        </div>
      )}

      {/* Board Outer Container */}
      <div
        className={`relative w-full aspect-square rounded-2xl overflow-hidden shadow-md border border-slate-300 dark:border-slate-700 bg-slate-200 dark:bg-slate-800 p-2 ${
          disabled ? 'opacity-95' : ''
        }`}
      >
        <div
          role="grid"
          aria-label={t('board.label')}
          aria-disabled={disabled ? 'true' : undefined}
          className="relative w-full h-full rounded-xl overflow-hidden grid grid-rows-8 grid-cols-8 ring-1 ring-slate-300 dark:ring-slate-600"
        >
          {displayRanks.map((rank, rIdx) => {
            const actualRankIdx = 8 - parseInt(rank, 10)
            return displayFiles.map((file, fIdx) => {
              const actualFileIdx = FILES.indexOf(file)
              const square = `${file}${rank}`
              const isLight = (rIdx + fIdx) % 2 === 0

              const piece = grid[actualRankIdx] ? grid[actualRankIdx][actualFileIdx] : null

              const isSelected = selectedSquare === square
              const isMoveFrom = moveFrom === square
              const isMoveTo = moveTo === square
              const isLegalTarget = legalTargetsMap.has(square)

              return (
                <button
                  key={square}
                  type="button"
                  role="button"
                  data-square={square}
                  data-legal-target={isLegalTarget ? 'true' : 'false'}
                  aria-label={getSquareAriaLabel(square, piece)}
                  aria-pressed={isSelected}
                  disabled={disabled}
                  onClick={() => handleSquareClick(square, piece)}
                  className={`relative flex items-center justify-center p-0 border-0 transition-colors duration-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600 dark:focus-visible:ring-blue-400 focus-visible:ring-inset focus-visible:z-20 ${
                    canInteract ? 'cursor-pointer' : 'cursor-default'
                  } ${
                    isLight
                      ? 'bg-[#ECEFF4] dark:bg-[#CBD5E1]'
                      : 'bg-[#7A90AC] dark:bg-[#475569]'
                  } ${
                    isMoveFrom ? '!bg-emerald-300/75 dark:!bg-emerald-500/55' : ''
                  } ${
                    isMoveTo ? '!bg-emerald-400/60 dark:!bg-emerald-400/50' : ''
                  } ${
                    isSelected
                      ? '!bg-blue-300/80 dark:!bg-blue-500/60 ring-2 ring-blue-600 dark:ring-blue-400 ring-inset'
                      : ''
                  }`}
                >
                  {/* Rank Label on left column */}
                  {fIdx === 0 && (
                    <span
                      aria-hidden="true"
                      className={`absolute top-0.5 left-1 text-[10px] font-bold leading-none pointer-events-none ${
                        isLight
                          ? 'text-slate-600 dark:text-slate-800'
                          : 'text-slate-100 dark:text-slate-100'
                      }`}
                    >
                      {rank}
                    </span>
                  )}

                  {/* File Label on bottom row */}
                  {rIdx === 7 && (
                    <span
                      aria-hidden="true"
                      className={`absolute bottom-0.5 right-1 text-[10px] font-bold leading-none pointer-events-none ${
                        isLight
                          ? 'text-slate-600 dark:text-slate-800'
                          : 'text-slate-100 dark:text-slate-100'
                      }`}
                    >
                      {file}
                    </span>
                  )}

                  {/* Legal Target Indicator */}
                  {isLegalTarget && !piece && (
                    <span
                      aria-hidden="true"
                      className="w-3.5 h-3.5 rounded-full bg-blue-600/50 dark:bg-blue-400/70 pointer-events-none"
                    />
                  )}
                  {isLegalTarget && piece && (
                    <span
                      aria-hidden="true"
                      className="absolute inset-1 rounded-full border-[3px] border-blue-600/70 dark:border-blue-400/80 pointer-events-none"
                    />
                  )}

                  {/* Piece */}
                  {piece && (
                    <span className="relative z-10 w-[84%] h-[84%] flex items-center justify-center transition-transform hover:scale-105 active:scale-95 pointer-events-none">
                      <ChessPiece piece={piece} />
                    </span>
                  )}
                </button>
              )
            })
          })}

          {/* SVG Arrow Overlay */}
          {arrowSvg}
        </div>

        {/* Pawn Promotion Picker Dialog */}
        {pendingPromotion && (
          <div
            className="absolute inset-0 z-30 flex items-center justify-center bg-slate-900/50 backdrop-blur-xs p-4"
            onClick={() => setSelectionState({ fen: effectiveFen, square: null, promotion: null })}
          >
            <div
              role="dialog"
              aria-modal="true"
              aria-label={t('board.choosePromotion')}
              className="rounded-2xl bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 shadow-xl p-4 w-full max-w-[260px]"
              onClick={(e) => e.stopPropagation()}
            >
              <p className="text-xs font-bold text-slate-800 dark:text-slate-100 text-center mb-3">
                {t('board.promotePrompt')}
              </p>
              <div className="grid grid-cols-4 gap-2">
                {PROMOTION_OPTIONS.map((opt) => {
                  const pieceChar =
                    pendingPromotion.color === 'w' ? opt.code.toUpperCase() : opt.code
                  return (
                    <button
                      key={opt.code}
                      type="button"
                      aria-label={t('board.promoteTo', { piece: opt.label })}
                      onClick={() => handleChoosePromotion(opt.code)}
                      className="flex flex-col items-center gap-1 p-2 rounded-xl border border-slate-200 dark:border-slate-600 bg-[#F8FAFC] dark:bg-slate-900 hover:bg-blue-50 dark:hover:bg-slate-700 hover:border-blue-400 transition-colors"
                    >
                      <span className="w-9 h-9 block">
                        <ChessPiece piece={pieceChar} />
                      </span>
                      <span className="text-[10px] font-semibold text-slate-700 dark:text-slate-200">
                        {opt.label}
                      </span>
                    </button>
                  )
                })}
              </div>
              <button
                type="button"
                onClick={() => setSelectionState({ fen: effectiveFen, square: null, promotion: null })}
                className="mt-3 w-full py-1.5 rounded-lg text-xs font-semibold text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-700 transition-colors"
              >
                {t('buttons.cancel')}
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  )
}
