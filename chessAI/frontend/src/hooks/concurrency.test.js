import { act, renderHook } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { useStockfishAnalysis } from './useStockfishAnalysis'
import { useAiChat } from './useAiChat'
import { useChessGame } from './useChessGame'
import { useProviderConfig } from './useProviderConfig'
import { useTheme } from './useTheme'
import * as api from '../services/api'
import * as aiClient from '../services/aiClient'
import { START_FEN } from '../lib/chess'

function createDeferred() {
  let resolve
  let reject
  const promise = new Promise((res, rej) => {
    resolve = res
    reject = rej
  })
  return { promise, resolve, reject }
}

describe('Concurrency & Hook Safety', () => {
  beforeEach(() => {
    vi.restoreAllMocks()
    window.localStorage.clear()
    document.documentElement.classList.remove('dark')
    vi.spyOn(api, 'getEngine').mockResolvedValue({ name: 'Stockfish 17' })
    vi.spyOn(api, 'stopEngine').mockResolvedValue({ stopped: true })
  })

  afterEach(() => {
    vi.restoreAllMocks()
  })

  it('ignores out-of-order Stockfish response when slow req #1 resolves after fast req #2', async () => {
    const req1 = createDeferred()
    const req2 = createDeferred()

    vi.spyOn(api, 'bestMove')
      .mockImplementationOnce(() => req1.promise)
      .mockImplementationOnce(() => req2.promise)

    const { result } = renderHook(() => useStockfishAnalysis())

    let p1
    let p2
    act(() => {
      p1 = result.current.analyze(START_FEN, 'w', 15)
      p2 = result.current.analyze(
        'rnbqkbnr/pppppppp/8/8/4P3/8/PPPP1PPP/RNBQKBNR b KQkq - 0 1',
        'b',
        15
      )
    })

    // Fast req #2 resolves first
    await act(async () => {
      req2.resolve({
        uci: 'e7e5',
        san: 'e5',
        score: { cp: -20, mate: null },
        lines: [{ rank: 1, move: 'e5', uci: 'e7e5', depth: 15, continuation: 'Nf3' }],
      })
      await p2
    })

    expect(result.current.bestMoveText).toBe('e5')
    expect(result.current.isLoading).toBe(false)

    // Slow req #1 resolves AFTER #2 -> must NOT clobber #2!
    await act(async () => {
      req1.resolve({
        uci: 'd2d4',
        san: 'd4',
        score: { cp: 50, mate: null },
        lines: [{ rank: 1, move: 'd4', uci: 'd2d4', depth: 15, continuation: 'd5' }],
      })
      await p1
    })

    expect(result.current.bestMoveText).toBe('e5')
    expect(result.current.bestMoveUci).toBe('e7e5')
    expect(result.current.status).toBe('Ready')
  })

  it('discards late Stockfish response if clearAnalysis() cleared activeFenRef', async () => {
    const req = createDeferred()
    vi.spyOn(api, 'bestMove').mockImplementationOnce(() => req.promise)

    const { result } = renderHook(() => useStockfishAnalysis())

    let p
    act(() => {
      p = result.current.analyze(START_FEN, 'w', 15)
    })

    act(() => {
      result.current.clearAnalysis()
    })

    await act(async () => {
      req.resolve({
        uci: 'e2e4',
        san: 'e4',
        score: { cp: 30, mate: null },
      })
      await p
    })

    expect(result.current.bestMoveText).toBe('')
    expect(result.current.bestMoveUci).toBe('')
    expect(result.current.lines).toEqual([])
    expect(result.current.activeDepth).toBeNull()
  })

  it('stopAnalysis aborts in-flight search, calls stopEngine, and transitions to stopped (e.g. switching to AI mode)', async () => {
    const req = createDeferred()
    let aborted = false
    vi.spyOn(api, 'bestMove').mockImplementationOnce((_fen, signal) => {
      signal?.addEventListener('abort', () => {
        aborted = true
        const err = new Error('Aborted')
        err.name = 'AbortError'
        req.reject(err)
      })
      return req.promise
    })

    const { result: sf } = renderHook(() => useStockfishAnalysis())
    const { result: chat } = renderHook(() => useAiChat(START_FEN))

    let analyzePromise
    act(() => {
      analyzePromise = sf.current.analyze(START_FEN, 'w', 16)
    })
    expect(sf.current.isLoading).toBe(true)

    // Simulate switching to AI mode -> stop Stockfish
    await act(async () => {
      chat.current.setMode('ai')
      sf.current.stopAnalysis()
      await analyzePromise
    })

    expect(aborted).toBe(true)
    expect(api.stopEngine).toHaveBeenCalledTimes(1)
    expect(sf.current.isLoading).toBe(false)
    expect(sf.current.status).toBe('stopped')
    expect(chat.current.mode).toBe('ai')
  })

  it('keeps isLoading true across 5 rapid FEN changes until only req #5 finishes', async () => {
    const deferreds = Array.from({ length: 5 }, () => createDeferred())
    const bestMoveSpy = vi.spyOn(api, 'bestMove')
    deferreds.forEach((d) => {
      bestMoveSpy.mockImplementationOnce((_fen, signal) => {
        signal?.addEventListener('abort', () => {
          const abortErr = new Error('Aborted')
          abortErr.name = 'AbortError'
          d.reject(abortErr)
        })
        return d.promise
      })
    })

    const { result } = renderHook(() => useStockfishAnalysis())
    const promises = []

    act(() => {
      for (let i = 0; i < 5; i++) {
        promises.push(result.current.analyze(`${START_FEN}`, 'w', 10 + i))
      }
    })

    // Flush aborted promises #1..#4
    await act(async () => {
      await Promise.allSettled(promises.slice(0, 4))
    })

    // Req #5 is still pending -> isLoading MUST still be true and status not 'stopped'
    expect(result.current.isLoading).toBe(true)
    expect(result.current.status).toContain('depth 14')

    // Now resolve req #5
    await act(async () => {
      deferreds[4].resolve({
        uci: 'g1f3',
        san: 'Nf3',
        score: { cp: 35, mate: null },
      })
      await promises[4]
    })

    expect(result.current.isLoading).toBe(false)
    expect(result.current.bestMoveText).toBe('Nf3')
    expect(result.current.status).toBe('Ready')
  })

  it('handles AI chat streaming cancellation and attaches moveValidation', async () => {
    const deferred = createDeferred()
    vi.spyOn(aiClient, 'streamAiChat').mockImplementationOnce(async ({ onDelta, signal }) => {
      onDelta('Try Nf3 or Qh5.', 'Try Nf3 or Qh5.')
      signal?.addEventListener('abort', () => {
        const err = new Error('Aborted')
        err.name = 'AbortError'
        deferred.reject(err)
      })
      return deferred.promise
    })

    const { result } = renderHook(() => useAiChat(START_FEN))

    let sendPromise
    act(() => {
      sendPromise = result.current.sendMessage('Analyze', {
        provider: 'openai',
        model: 'gpt-4o-mini',
        fen: START_FEN,
      })
    })

    expect(result.current.isStreaming).toBe(true)

    await act(async () => {
      result.current.stopStreaming()
      await sendPromise
    })

    expect(result.current.isStreaming).toBe(false)
    const assistantMsg = result.current.messages.find((m) => m.role === 'assistant')
    expect(assistantMsg.aborted).toBe(true)
    expect(assistantMsg.moveValidation.legalMoves).toEqual(['Nf3'])
    expect(assistantMsg.moveValidation.illegalMoves).toEqual(['Qh5'])
    expect(assistantMsg.moveValidation.hasIllegal).toBe(true)
  })

  it('leaves NO empty assistant bubble on 401 provider error and maps friendly message', async () => {
    const consoleSpy = vi.spyOn(console, 'error').mockImplementation(() => {})
    const err401 = new Error('{"error":{"message":"User not found.","code":401,"user_id":"u_123"}}')
    err401.status = 401
    vi.spyOn(aiClient, 'streamAiChat').mockRejectedValueOnce(err401)

    const { result } = renderHook(() => useAiChat(START_FEN))

    await act(async () => {
      await result.current.sendMessage('Best move?', {
        provider: 'openrouter',
        apiKey: 'sk-or-v1-badkey999',
        model: 'gpt-4o-mini',
        fen: START_FEN,
        locale: 'en',
      })
    })

    expect(result.current.isStreaming).toBe(false)
    expect(result.current.error).toMatch(/invalid.*OpenRouter/i)
    expect(result.current.error).not.toContain('user_id')
    expect(result.current.error).not.toContain('{')

    // Only the user message should exist; NO empty assistant bubble
    expect(result.current.messages).toHaveLength(1)
    expect(result.current.messages[0].role).toBe('user')
    expect(consoleSpy).toHaveBeenCalled()
    consoleSpy.mockRestore()
  })

  it('useProviderConfig persists autoAnalyze, bestMoveGuidance, boardOrientation and blocks incompatible models', async () => {
    vi.spyOn(aiClient, 'fetchProviderModels').mockResolvedValueOnce([
      { id: 'scaledown/toolcall:free', label: 'Scaledown Toolcall' },
      { id: 'gpt-4o-mini', label: 'GPT-4o mini' },
    ])

    const { result } = renderHook(() => useProviderConfig('openrouter'))

    expect(result.current.autoAnalyze).toBe(true)
    expect(result.current.bestMoveGuidance).toBe('both')
    expect(result.current.boardOrientation).toBe('auto')

    act(() => {
      result.current.setAutoAnalyze(false)
      result.current.setBestMoveGuidance('white')
      result.current.setBoardOrientation('back')
    })

    expect(window.localStorage.getItem('chessai:autoAnalyze')).toBe('false')
    expect(window.localStorage.getItem('chessai:bestMoveGuidance')).toBe('white')
    expect(window.localStorage.getItem('chessai:orientation')).toBe('back')

    // Manual incompatible model should be flagged and blocked from activeModel
    act(() => {
      result.current.setManualModelId('scaledown/toolcall:free')
    })
    expect(result.current.isActiveModelCompatible).toBe(false)
    expect(result.current.activeModel).toBe('')

    // Discover models filters out toolcall models
    act(() => {
      result.current.setManualModelId('')
    })
    await act(async () => {
      await result.current.discoverModels(true)
    })
    expect(result.current.models).toEqual([{ id: 'gpt-4o-mini', label: 'GPT-4o mini' }])
    expect(result.current.selectedModel).toBe('gpt-4o-mini')
    expect(result.current.activeModel).toBe('gpt-4o-mini')
  })

  it('useTheme toggles dark class on documentElement and persists to localStorage', () => {
    const { result } = renderHook(() => useTheme())
    expect(result.current.theme).toBe('light')
    expect(document.documentElement.classList.contains('dark')).toBe(false)

    act(() => {
      result.current.toggleTheme()
    })
    expect(result.current.theme).toBe('dark')
    expect(document.documentElement.classList.contains('dark')).toBe(true)
    expect(window.localStorage.getItem('chessai:theme')).toBe('dark')
  })

  it('useChessGame reloads Chess on setTurn and preserves PGN after goToMove', () => {
    const { result } = renderHook(() => useChessGame())

    act(() => {
      result.current.makeMove('e2', 'e4')
    })
    act(() => {
      result.current.makeMove('e7', 'e5')
    })
    act(() => {
      result.current.goToMove(1)
    })

    // Full PGN should still contain both moves even while viewing ply 1
    expect(result.current.exportPgn()).toContain('1. e4 e5')

    // Switching turn should reload internal Chess instance so Black can move
    act(() => {
      result.current.setTurn('w')
    })
    expect(result.current.turn).toBe('w')
    let moveResult
    act(() => {
      moveResult = result.current.makeMove('d2', 'd4')
    })
    expect(moveResult).toBeTruthy()
    expect(moveResult.move.san).toBe('d4')
  })
})
