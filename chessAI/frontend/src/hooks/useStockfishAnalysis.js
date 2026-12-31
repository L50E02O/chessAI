import { useCallback, useEffect, useRef, useState } from 'react'
import { bestMove, getEngine, stopEngine } from '../services/api'
import { formatScore, formatScoreWithSide } from '../lib/chess'

export function useStockfishAnalysis() {
  const [isLoading, setIsLoading] = useState(false)
  const [status, setStatus] = useState('Ready')
  const [error, setError] = useState(null)
  const [bestMoveText, setBestMoveText] = useState('')
  const [bestMoveUci, setBestMoveUci] = useState('')
  const [scoreText, setScoreText] = useState('0.00 Equal')
  const [evalScore, setEvalScore] = useState({ cp: 0, mate: null })
  const [lines, setLines] = useState([])
  const [engineName, setEngineName] = useState(null)
  const [lastAnalyzedFen, setLastAnalyzedFen] = useState(null)
  const [activeDepth, setActiveDepth] = useState(null)

  const abortControllerRef = useRef(null)
  const requestIdRef = useRef(0)
  const activeFenRef = useRef(null)

  useEffect(() => {
    let active = true
    getEngine()
      .then((data) => {
        if (active && data?.name) setEngineName(data.name)
      })
      .catch(() => {})

    return () => {
      active = false
      requestIdRef.current += 1
      activeFenRef.current = null
      if (abortControllerRef.current) {
        abortControllerRef.current.abort()
        abortControllerRef.current = null
      }
    }
  }, [])

  const clearAnalysis = useCallback(() => {
    activeFenRef.current = null
    setBestMoveText('')
    setBestMoveUci('')
    setScoreText('0.00 Equal')
    setEvalScore({ cp: 0, mate: null })
    setLines([])
    setError(null)
    setActiveDepth(null)
    setLastAnalyzedFen(null)
  }, [])

  const analyze = useCallback(async (targetFen, targetTurn, targetDepth = 15) => {
    const requestId = ++requestIdRef.current
    activeFenRef.current = targetFen

    if (abortControllerRef.current) {
      abortControllerRef.current.abort()
    }
    const controller = new AbortController()
    abortControllerRef.current = controller

    setIsLoading(true)
    setError(null)
    setActiveDepth(targetDepth)
    setStatus(`Analyzing position with Stockfish (depth ${targetDepth})...`)

    try {
      const data = await bestMove(targetFen, controller.signal, targetTurn, targetDepth)

      // Guard against stale / out-of-order responses by BOTH requestId AND activeFen
      if (requestId !== requestIdRef.current || activeFenRef.current !== targetFen) {
        return null
      }

      if (data?.error) {
        setError(data.error)
        setStatus(`Error: ${data.error}`)
        return data
      }

      const uci = data?.uci || ''
      const san = data?.san || uci
      setBestMoveUci(uci)
      setBestMoveText(san)

      const scoreObj = data?.score ?? { cp: 0, mate: null }
      const formattedWithSide = data?.score
        ? formatScoreWithSide(scoreObj)
        : data?.score_text || '0.00 Equal'
      const rawScoreText = data?.score_text || formatScore(scoreObj)

      setScoreText(formattedWithSide)
      setEvalScore(scoreObj)
      setLastAnalyzedFen(targetFen)
      setActiveDepth(data?.depth ?? targetDepth)

      if (Array.isArray(data?.lines) && data.lines.length > 0) {
        setLines(data.lines)
      } else if (san) {
        setLines([
          {
            rank: 1,
            move: san,
            uci,
            score_text: rawScoreText,
            depth: data?.depth ?? targetDepth,
            nps: data?.nps || '',
            continuation: (data?.pv || []).slice(1).join(' '),
          },
        ])
      } else {
        setLines([])
      }

      setStatus('Ready')
      return data
    } catch (err) {
      // Stale request abort or error must NEVER clobber newer request state
      if (requestId !== requestIdRef.current || activeFenRef.current !== targetFen) {
        return null
      }

      if (err?.name === 'AbortError') {
        setStatus('stopped')
        return null
      }

      setError(err?.message || 'Error communicating with analysis engine')
      setStatus('Engine error')
      return null
    } finally {
      if (requestId === requestIdRef.current) {
        setIsLoading(false)
        abortControllerRef.current = null
      }
    }
  }, [])

  const stopAnalysis = useCallback(() => {
    requestIdRef.current += 1
    activeFenRef.current = null
    if (abortControllerRef.current) {
      abortControllerRef.current.abort()
      abortControllerRef.current = null
    }
    stopEngine()
    setIsLoading(false)
    setStatus('stopped')
  }, [])

  const resetAnalysis = useCallback(() => {
    requestIdRef.current += 1
    if (abortControllerRef.current) {
      abortControllerRef.current.abort()
      abortControllerRef.current = null
    }
    setIsLoading(false)
    clearAnalysis()
    setStatus('Ready')
  }, [clearAnalysis])

  const applyExternalResult = useCallback((data) => {
    requestIdRef.current += 1
    activeFenRef.current = data?.fen || null
    if (abortControllerRef.current) {
      abortControllerRef.current.abort()
      abortControllerRef.current = null
    }
    setIsLoading(false)
    if (data?.uci) {
      setBestMoveUci(data.uci)
      setBestMoveText(data.san || data.uci)
    }
    if (data?.score) {
      setEvalScore(data.score)
      setScoreText(formatScoreWithSide(data.score))
    } else if (data?.score_text) {
      setScoreText(data.score_text)
    }
    if (Array.isArray(data?.lines) && data.lines.length > 0) {
      setLines(data.lines)
    }
    if (data?.fen) {
      setLastAnalyzedFen(data.fen)
    }
    if (data?.depth != null) {
      setActiveDepth(data.depth)
    }
    if (data?.error) {
      setError(data.error)
      setStatus(`Error: ${data.error}`)
    } else {
      setError(null)
      setStatus('Ready')
    }
  }, [])

  return {
    isLoading,
    status,
    error,
    bestMoveText,
    bestMoveUci,
    scoreText,
    evalScore,
    lines,
    engineName,
    lastAnalyzedFen,
    activeDepth,
    setError,
    setStatus,
    analyze,
    stopAnalysis,
    cancel: stopAnalysis,
    clearAnalysis,
    resetAnalysis,
    applyExternalResult,
  }
}
