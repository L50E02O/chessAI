import { Chess } from 'chess.js'

export const START_FEN = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1'

const DEFAULT_FEN_FIELDS = ['', 'w', '-', '-', '0', '1']

function looksLikeFen(text) {
  return !text.includes('[') && text.split(/\s+/)[0].includes('/')
}

function stripInvalidFenPrefix(message) {
  return String(message || '').replace(/^(?:Invalid FEN:\s*)+/i, '').trim()
}

function findKingSquare(boardStr, kingChar) {
  const ranks = boardStr.split('/')
  const files = 'abcdefgh'
  for (let r = 0; r < 8; r++) {
    let f = 0
    for (const ch of ranks[r]) {
      if (ch >= '1' && ch <= '8') {
        f += Number(ch)
      } else {
        if (ch === kingChar) {
          return `${files[f]}${8 - r}`
        }
        f += 1
      }
    }
  }
  return null
}

/**
 * Sanitize and validate a FEN string.
 * Supports normalizing incomplete FENs (1-5 fields -> pads `w - - 0 1` with warnings).
 * Rejects corrupt FENs, missing kings, multiple kings, and OPPOSITE_CHECK.
 *
 * @param {string} rawFen
 * @returns {{
 *   valid: boolean,
 *   fen: string | null,
 *   sanitized: boolean,
 *   warnings: string[],
 *   errorCode: string | null,
 *   error: string | null
 * }}
 */
export function sanitizeAndValidateFen(rawFen) {
  const trimmed = String(rawFen ?? '').trim()
  if (!trimmed) {
    return {
      valid: false,
      fen: null,
      sanitized: false,
      warnings: [],
      errorCode: 'INVALID_FEN',
      error: 'FEN cannot be empty.',
    }
  }

  const parts = trimmed.split(/\s+/)
  if (parts.length > 6) {
    return {
      valid: false,
      fen: null,
      sanitized: false,
      warnings: [],
      errorCode: 'INVALID_FEN',
      error: `FEN has too many fields (${parts.length}).`,
    }
  }

  const warnings = []
  let sanitized = false
  const originalLen = parts.length
  while (parts.length < 6) {
    parts.push(DEFAULT_FEN_FIELDS[parts.length])
    sanitized = true
  }
  if (sanitized) {
    warnings.push(
      `Incomplete FEN (${originalLen} field${originalLen === 1 ? '' : 's'}); padded missing fields with defaults.`
    )
  }

  const [placement, turn, castling, enPassant, halfmove, fullmove] = parts

  // Validate piece placement & king counts
  const ranks = placement.split('/')
  if (ranks.length !== 8) {
    return {
      valid: false,
      fen: null,
      sanitized,
      warnings,
      errorCode: 'INVALID_FEN',
      error: `FEN must contain 8 ranks (found ${ranks.length}).`,
    }
  }

  let whiteKings = 0
  let blackKings = 0
  for (let i = 0; i < 8; i++) {
    const rank = ranks[i]
    let sum = 0
    for (const ch of rank) {
      if (ch >= '1' && ch <= '8') {
        sum += Number(ch)
      } else if (/^[pnbrqkPNBRQK]$/.test(ch)) {
        sum += 1
        if (ch === 'K') whiteKings += 1
        if (ch === 'k') blackKings += 1
      } else {
        return {
          valid: false,
          fen: null,
          sanitized,
          warnings,
          errorCode: 'INVALID_FEN',
          error: `Invalid character '${ch}' in rank ${8 - i}.`,
        }
      }
    }
    if (sum !== 8) {
      return {
        valid: false,
        fen: null,
        sanitized,
        warnings,
        errorCode: 'INVALID_FEN',
        error: `Rank ${8 - i} does not sum to 8 squares (got ${sum}).`,
      }
    }
  }

  if (whiteKings === 0 || blackKings === 0) {
    return {
      valid: false,
      fen: null,
      sanitized,
      warnings,
      errorCode: 'MISSING_KING',
      error:
        whiteKings === 0 && blackKings === 0
          ? 'Both White and Black kings are missing.'
          : whiteKings === 0
            ? 'White king is missing.'
            : 'Black king is missing.',
    }
  }

  if (whiteKings > 1 || blackKings > 1) {
    return {
      valid: false,
      fen: null,
      sanitized,
      warnings,
      errorCode: 'TOO_MANY_KINGS',
      error:
        whiteKings > 1
          ? `Too many White kings (${whiteKings}).`
          : `Too many Black kings (${blackKings}).`,
    }
  }

  if (turn !== 'w' && turn !== 'b') {
    return {
      valid: false,
      fen: null,
      sanitized,
      warnings,
      errorCode: 'INVALID_FEN',
      error: `Invalid active color '${turn}'.`,
    }
  }

  if (castling !== '-' && (!/^[KQkq]{1,4}$/.test(castling) || new Set(castling).size !== castling.length)) {
    return {
      valid: false,
      fen: null,
      sanitized,
      warnings,
      errorCode: 'INVALID_FEN',
      error: `Invalid castling rights '${castling}'.`,
    }
  }

  if (enPassant !== '-' && !/^[a-h][36]$/.test(enPassant)) {
    return {
      valid: false,
      fen: null,
      sanitized,
      warnings,
      errorCode: 'INVALID_FEN',
      error: `Invalid en passant square '${enPassant}'.`,
    }
  }

  if (!/^\d+$/.test(halfmove) || !/^[1-9]\d*$/.test(fullmove)) {
    return {
      valid: false,
      fen: null,
      sanitized,
      warnings,
      errorCode: 'INVALID_FEN',
      error: 'Invalid move counters in FEN.',
    }
  }

  const normalizedFen = parts.join(' ')

  // Check for OPPOSITE_CHECK: side NOT to move is already in check
  try {
    const probe = new Chess(normalizedFen, { skipValidation: true })
    const opponentColor = turn === 'w' ? 'b' : 'w'
    const opponentKingSq = findKingSquare(placement, opponentColor === 'w' ? 'K' : 'k')
    if (opponentKingSq && probe.isAttacked(opponentKingSq, turn)) {
      return {
        valid: false,
        fen: null,
        sanitized,
        warnings,
        errorCode: 'OPPOSITE_CHECK',
        error: 'Illegal position: the side not to move is already in check.',
      }
    }
  } catch (err) {
    return {
      valid: false,
      fen: null,
      sanitized,
      warnings,
      errorCode: 'INVALID_FEN',
      error: stripInvalidFenPrefix(err.message) || 'Invalid FEN.',
    }
  }

  // Final strict validation with chess.js
  try {
    const game = new Chess(normalizedFen)
    return {
      valid: true,
      fen: game.fen(),
      sanitized,
      warnings,
      errorCode: null,
      error: null,
    }
  } catch (err) {
    return {
      valid: false,
      fen: null,
      sanitized,
      warnings,
      errorCode: 'INVALID_FEN',
      error: stripInvalidFenPrefix(err.message) || 'Invalid FEN.',
    }
  }
}

/**
 * Parse user input (FEN or PGN) into a navigable history.
 * @returns {{ fens: string[], moves: string[], warnings?: string[] }} fens.length === moves.length + 1
 * @throws {Error} with a readable message when the input is empty or invalid.
 */
export function parseImport(text) {
  const input = (text || '').trim()
  if (!input) {
    throw new Error('Please paste a FEN or PGN.')
  }

  if (looksLikeFen(input)) {
    const validation = sanitizeAndValidateFen(input)
    if (!validation.valid) {
      throw new Error(`Invalid FEN: ${stripInvalidFenPrefix(validation.error)}`)
    }
    return { fens: [validation.fen], moves: [] }
  }

  const game = new Chess()
  try {
    game.loadPgn(input)
  } catch (err) {
    const msg = String(err.message || '').replace(/^(?:Invalid PGN:\s*)+/i, '').trim()
    throw new Error(`Invalid PGN: ${msg}`, { cause: err })
  }
  const verbose = game.history({ verbose: true })
  if (verbose.length === 0) {
    return { fens: [game.fen()], moves: [] }
  }
  return {
    fens: [verbose[0].before, ...verbose.map((m) => m.after)],
    moves: verbose.map((m) => m.san),
  }
}

/**
 * Return `fen` with `color` ('w' | 'b') to move and en passant cleared.
 * @throws {Error} if the side currently to move is in check (it cannot become the side not to move).
 */
export function setFenTurn(fen, color) {
  const current = new Chess(fen)
  if (current.turn() === color) return fen
  if (current.inCheck()) {
    throw new Error('Cannot switch turn: the side to move is in check.')
  }
  const parts = fen.trim().split(/\s+/)
  parts[1] = color
  parts[3] = '-'
  const next = parts.join(' ')
  const validation = sanitizeAndValidateFen(next)
  if (!validation.valid) {
    throw new Error(validation.error || 'Cannot switch turn.')
  }
  return validation.fen
}

/** Format an engine score ({cp, mate}, White perspective) as text. */
export function formatScore(score) {
  if (score && score.mate != null) {
    return score.mate > 0 ? `M${score.mate}` : `-M${Math.abs(score.mate)}`
  }
  if (score && score.cp != null) {
    if (score.cp === 0) return '0.00'
    const value = (score.cp / 100).toFixed(2)
    return score.cp > 0 ? `+${value}` : value
  }
  return '0.00'
}

/**
 * Determine which side leads for a given engine score ({cp, mate}, White perspective).
 * Fixes the Black mate bug where mate < 0 with cp == null previously defaulted to White.
 * @returns {'White' | 'Black' | 'Equal'}
 */
export function getScoreSide(score) {
  if (!score) return 'Equal'
  if (score.mate != null) {
    return score.mate > 0 ? 'White' : 'Black'
  }
  if (score.cp != null) {
    if (score.cp > 0) return 'White'
    if (score.cp < 0) return 'Black'
    return 'Equal'
  }
  return 'Equal'
}

/** Format an engine score with the leading side label (e.g. '-M1 Black', 'M2 White', '+1.42 White'). */
export function formatScoreWithSide(score) {
  const text = formatScore(score)
  const side = getScoreSide(score)
  if (side === 'Equal') return `${text} Equal`
  return `${text} ${side}`
}

/** Map an engine score to the White share of the eval bar (0..100). */
export function evalToWhitePercent(score) {
  if (!score) return 50
  if (score.mate != null) return score.mate > 0 ? 100 : 0
  if (score.cp == null) return 50
  const winning = 2 / (1 + Math.exp(-score.cp / 400)) - 1 // -1..1
  return Math.min(95, Math.max(5, 50 + 50 * winning))
}

/**
 * Check whether the current board has insufficient mating material:
 * - K vs K
 * - K+B vs K
 * - K+N vs K
 * - K+B vs K+B with bishops on the SAME square color
 * Returns false for K+B vs K+B with bishops on OPPOSITE square colors.
 */
function isInsufficientMaterialBoard(game) {
  const board = game.board()
  const minors = []

  for (let r = 0; r < 8; r++) {
    for (let f = 0; f < 8; f++) {
      const piece = board[r][f]
      if (!piece || piece.type === 'k') continue
      if (piece.type === 'p' || piece.type === 'r' || piece.type === 'q') {
        return false
      }
      minors.push({
        type: piece.type,
        color: piece.color,
        squareColor: (r + f) % 2,
      })
    }
  }

  // K vs K, K+B vs K, K+N vs K
  if (minors.length <= 1) return true

  // All remaining minors are bishops on the exact same square color (covers K+B vs K+B same color)
  if (minors.every((m) => m.type === 'b')) {
    const firstSquareColor = minors[0].squareColor
    if (minors.every((m) => m.squareColor === firstSquareColor)) {
      return true
    }
  }

  return false
}

/**
 * Inspect a FEN (or optional Chess instance) for terminal game-over / draw conditions.
 *
 * @param {string} fen
 * @param {Chess | null} [chessInstance]
 * @returns {{
 *   isGameOver: boolean,
 *   isDraw: boolean,
 *   reason: 'checkmate' | 'stalemate' | 'insufficient_material' | 'threefold_repetition' | 'fifty_move_rule' | 'draw' | null,
 *   winner: 'w' | 'b' | null
 * }}
 */
export function getGameOverInfo(fen, chessInstance = null) {
  const game = chessInstance || new Chess(fen)

  if (game.isCheckmate()) {
    return {
      isGameOver: true,
      isDraw: false,
      reason: 'checkmate',
      winner: game.turn() === 'w' ? 'b' : 'w',
    }
  }

  if (game.isStalemate()) {
    return {
      isGameOver: true,
      isDraw: true,
      reason: 'stalemate',
      winner: null,
    }
  }

  if (isInsufficientMaterialBoard(game)) {
    return {
      isGameOver: true,
      isDraw: true,
      reason: 'insufficient_material',
      winner: null,
    }
  }

  if (typeof game.isThreefoldRepetition === 'function' && game.isThreefoldRepetition()) {
    return {
      isGameOver: true,
      isDraw: true,
      reason: 'threefold_repetition',
      winner: null,
    }
  }

  const effectiveFen = String(fen || game.fen() || '').trim()
  const halfmove = Number(effectiveFen.split(/\s+/)[4] || 0)
  if (
    halfmove >= 100 ||
    (typeof game.isDrawByFiftyMoves === 'function' && game.isDrawByFiftyMoves())
  ) {
    return {
      isGameOver: true,
      isDraw: true,
      reason: 'fifty_move_rule',
      winner: null,
    }
  }

  if (game.isDraw()) {
    return {
      isGameOver: true,
      isDraw: true,
      reason: 'draw',
      winner: null,
    }
  }

  return {
    isGameOver: false,
    isDraw: false,
    reason: null,
    winner: null,
  }
}

/**
 * Determine whether the best-move guidance arrow/hint should be shown
 * for the given guidance setting and active turn.
 *
 * @param {'both' | 'white' | 'black' | 'off'} guidance
 * @param {'w' | 'b'} turn
 * @returns {boolean}
 */
export function shouldShowBestMove(guidance, turn) {
  switch (guidance) {
    case 'both':
      return true
    case 'white':
      return turn === 'w'
    case 'black':
      return turn === 'b'
    case 'off':
      return false
    default:
      return true
  }
}

/**
 * Return the current game status for a valid FEN.
 * @returns {'checkmate' | 'stalemate' | 'draw' | 'ongoing'}
 */
export function getPositionStatus(fen) {
  const game = new Chess(fen)
  if (game.isCheckmate()) return 'checkmate'
  if (game.isStalemate()) return 'stalemate'
  if (game.isDraw()) return 'draw'
  return 'ongoing'
}
