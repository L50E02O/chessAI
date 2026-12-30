import { act, renderHook } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { useStockfishAnalysis } from './useStockfishAnalysis'
import { useAiChat } from './useAiChat'
import { useChessGame } from './useChessGame'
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
    vi.spyOn(api, 'getEngine').mockResolvedValue({ name: 'Stockfish 17' })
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

    // Req #5 is still pending -> isLoading MUST still be true and status not 'Analysis cancelled'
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
