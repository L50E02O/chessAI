import { Chess } from 'chess.js'

const SQUARE_CONTEXT_RE =
  /(?:^|[\s(,;:])(?:on|at|from|to|square|squares|control|controls|controlling|weak|key|en|casilla|desde|hacia|sobre)\s+$/i

// Castling: O-O-O, O-O, 0-0-0, 0-0
const CASTLING_RE = /(?<![A-Za-z0-9/])(?:O-O-O|O-O|0-0-0|0-0)[+#]?(?![A-Za-z0-9/-])/g

// UCI moves: e2e4, e7e8q (4 chars + optional promotion piece)
const UCI_RE = /(?<![A-Za-z0-9/])([a-h][1-8][a-h][1-8][qrbn]?)(?![A-Za-z0-9/])/g

// Piece SAN moves: Nf3, Bxc6+, Nbd2, R1e2, Qh4#, etc.
const PIECE_SAN_RE = /(?<![A-Za-z0-9/])([KQRBN][a-h]?[1-8]?x?[a-h][1-8](?:=[QRBN])?[+#]?)(?![A-Za-z0-9/])/g

// Pawn capture or promotion SAN: exd5, axb6+, e8=Q, e8=Q#, cxd8=N+
const PAWN_COMPLEX_SAN_RE =
  /(?<![A-Za-z0-9/])((?:[a-h]x[a-h][1-8](?:=[QRBN])?|[a-h][18]=[QRBN])[+#]?)(?![A-Za-z0-9/])/g

// Simple pawn push SAN: e4, d5, c6+, a3#
const PAWN_SIMPLE_SAN_RE = /(?<![A-Za-z0-9/])([a-h][1-8][+#]?)(?![A-Za-z0-9/])/g

function stripSanAnnotations(move) {
  return move.replace(/[+#!?]+$/, '')
}

function normalizeCastling(token) {
  return token.replace(/^0-0-0/, 'O-O-O').replace(/^0-0/, 'O-O')
}

function isInsideFen(text, index) {
  // Check surrounding non-whitespace token for '/' characters typical of FEN
  let start = index
  while (start > 0 && !/\s/.test(text[start - 1])) start -= 1
  let end = index
  while (end < text.length && !/\s/.test(text[end])) end += 1
  const token = text.slice(start, end)
  return (token.match(/\//g) || []).length >= 3
}

/**
 * Extract candidate chess moves (SAN & UCI) from AI response text and validate
 * each against the legal moves of `fen`.
 *
 * @param {string} text
 * @param {string} fen
 * @returns {{ legalMoves: string[], illegalMoves: string[], hasIllegal: boolean }}
 */
export function validateAiResponseMoves(text, fen) {
  if (!text || typeof text !== 'string' || !fen) {
    return { legalMoves: [], illegalMoves: [], hasIllegal: false }
  }

  let game
  try {
    game = new Chess(fen)
  } catch {
    return { legalMoves: [], illegalMoves: [], hasIllegal: false }
  }

  const verboseMoves = game.moves({ verbose: true })
  const legalSanNormalized = new Set(verboseMoves.map((m) => stripSanAnnotations(m.san)))
  const legalUci = new Set(verboseMoves.map((m) => `${m.from}${m.to}${m.promotion || ''}`))

  // Collect candidate spans so overlapping regexes (e.g. 'e4' inside 'Be4' or 'e2e4') are not double-counted
  const occupied = []
  const candidates = []

  const isOccupied = (start, end) =>
    occupied.some(([s, e]) => start < e && end > s)

  const addMatches = (regex, type, filterFn = null) => {
    regex.lastIndex = 0
    let match
    while ((match = regex.exec(text)) !== null) {
      const token = match[1] || match[0]
      const start = match.index
      const end = start + match[0].length
      if (isOccupied(start, end)) continue
      if (isInsideFen(text, start)) continue
      if (filterFn && !filterFn(token, start, end)) continue
      occupied.push([start, end])
      candidates.push({ token, type, index: start })
    }
  }

  // Order matters: more specific patterns claim spans first
  addMatches(CASTLING_RE, 'castling')
  addMatches(UCI_RE, 'uci')
  addMatches(PIECE_SAN_RE, 'san')
  addMatches(PAWN_COMPLEX_SAN_RE, 'san')
  addMatches(PAWN_SIMPLE_SAN_RE, 'pawn_simple', (token, start) => {
    // Ignore bare square references like "knight on f3", "weak square d5", "en e4"
    const prefix = text.slice(Math.max(0, start - 24), start)
    if (SQUARE_CONTEXT_RE.test(prefix)) {
      return false
    }
    return true
  })

  candidates.sort((a, b) => a.index - b.index)

  const legalMoves = []
  const illegalMoves = []
  const seenLegal = new Set()
  const seenIllegal = new Set()

  for (const { token, type } of candidates) {
    let isLegal
    if (type === 'uci') {
      isLegal = legalUci.has(token.toLowerCase())
    } else if (type === 'castling') {
      const norm = stripSanAnnotations(normalizeCastling(token))
      isLegal = legalSanNormalized.has(norm)
    } else {
      const norm = stripSanAnnotations(token)
      isLegal = legalSanNormalized.has(norm)
    }

    if (isLegal) {
      if (!seenLegal.has(token)) {
        seenLegal.add(token)
        legalMoves.push(token)
      }
    } else {
      if (!seenIllegal.has(token)) {
        seenIllegal.add(token)
        illegalMoves.push(token)
      }
    }
  }

  return {
    legalMoves,
    illegalMoves,
    hasIllegal: illegalMoves.length > 0,
  }
}
