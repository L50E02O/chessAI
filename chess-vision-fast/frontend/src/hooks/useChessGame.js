import { useCallback, useMemo, useRef, useState } from 'react'
import { Chess } from 'chess.js'
import {
  START_FEN,
  getPositionStatus,
  parseImport,
  sanitizeAndValidateFen,
  setFenTurn,
} from '../lib/chess'

function resolveInitialState(initialFen) {
  const c = new Chess()
  try {
    c.load(initialFen)
  } catch {
    c.reset()
  }
  return { fen: c.fen(), turn: c.turn() }
}

export function useChessGame(initialFen = START_FEN) {
  const [initial] = useState(() => resolveInitialState(initialFen))
  const chessRef = useRef(null)

  const getGame = useCallback((targetFen) => {
    if (!chessRef.current) {
      chessRef.current = new Chess()
    }
    if (targetFen && chessRef.current.fen() !== targetFen) {
      chessRef.current.load(targetFen)
    }
    return chessRef.current
  }, [])

  const [fen, setFen] = useState(initial.fen)
  const [turn, setTurnState] = useState(initial.turn)
  const [historyFens, setHistoryFens] = useState(() => [initial.fen])
  const [historyMoves, setHistoryMoves] = useState([])
  const [historyIndex, setHistoryIndex] = useState(0)
  const [flipped, setFlipped] = useState(false)

  const positionStatus = useMemo(() => {
    try {
      return getPositionStatus(fen)
    } catch {
      return 'ongoing'
    }
  }, [fen])

  const makeMove = useCallback(
    (from, to, promotion = 'q') => {
      try {
        const game = getGame(fen)
        const move = game.move({ from, to, promotion })
        if (!move) return null

        const nextFen = game.fen()
        const nextTurn = game.turn()

        const nextFens = historyFens.slice(0, historyIndex + 1)
        const nextMoves = historyMoves.slice(0, historyIndex)
        nextFens.push(nextFen)
        nextMoves.push(move.san)

        setFen(nextFen)
        setTurnState(nextTurn)
        setHistoryFens(nextFens)
        setHistoryMoves(nextMoves)
        setHistoryIndex(nextFens.length - 1)

        return { move, fen: nextFen, turn: nextTurn }
      } catch {
        return null
      }
    },
    [fen, historyFens, historyMoves, historyIndex, getGame]
  )

  const setTurn = useCallback(
    (color) => {
      const nextFen = setFenTurn(fen, color)
      const game = getGame(nextFen)
      setFen(nextFen)
      setTurnState(game.turn())
      setHistoryFens([nextFen])
      setHistoryMoves([])
      setHistoryIndex(0)
      return nextFen
    },
    [fen, getGame]
  )

  const goToMove = useCallback(
    (idx) => {
      if (idx < 0 || idx >= historyFens.length) return null
      const targetFen = historyFens[idx]
      const game = getGame(targetFen)
      const nextTurn = game.turn()
      setHistoryIndex(idx)
      setFen(targetFen)
      setTurnState(nextTurn)
      return { fen: targetFen, turn: nextTurn }
    },
    [historyFens, getGame]
  )

  const importPosition = useCallback(
    (textOrParsed) => {
      const parsed =
        typeof textOrParsed === 'string' ? parseImport(textOrParsed) : textOrParsed
      const targetFen = parsed.fens[parsed.fens.length - 1]
      const game = getGame(targetFen)
      const nextTurn = game.turn()
      setFen(targetFen)
      setTurnState(nextTurn)
      setHistoryFens(parsed.fens)
      setHistoryMoves(parsed.moves)
      setHistoryIndex(parsed.fens.length - 1)
      return { fen: targetFen, turn: nextTurn, fens: parsed.fens, moves: parsed.moves }
    },
    [getGame]
  )

  const loadFen = useCallback(
    (rawFen) => {
      const validation = sanitizeAndValidateFen(rawFen)
      if (!validation.valid) {
        throw new Error(validation.error || 'Invalid FEN')
      }
      const game = getGame(validation.fen)
      const nextTurn = game.turn()
      setFen(validation.fen)
      setTurnState(nextTurn)
      setHistoryFens([validation.fen])
      setHistoryMoves([])
      setHistoryIndex(0)
      return validation
    },
    [getGame]
  )

  const reset = useCallback(() => {
    const game = getGame()
    game.reset()
    const start = game.fen()
    setFen(start)
    setTurnState('w')
    setHistoryFens([start])
    setHistoryMoves([])
    setHistoryIndex(0)
    return start
  }, [getGame])

  const exportPgn = useCallback(() => {
    const startFen = historyFens[0] || START_FEN
    const replay = new Chess()
    if (startFen !== START_FEN) {
      replay.load(startFen)
    }
    for (const san of historyMoves) {
      try {
        replay.move(san)
      } catch {
        break
      }
    }
    const pgn = replay.pgn()
    if (pgn && pgn.trim()) return pgn
    return `[SetUp "1"]\n[FEN "${startFen}"]\n`
  }, [historyFens, historyMoves])

  const toggleFlip = useCallback(() => {
    setFlipped((prev) => !prev)
  }, [])

  return {
    fen,
    turn,
    historyFens,
    historyMoves,
    historyIndex,
    flipped,
    positionStatus,
    setFlipped,
    toggleFlip,
    makeMove,
    setTurn,
    goToMove,
    importPosition,
    loadFen,
    reset,
    exportPgn,
  }
}
