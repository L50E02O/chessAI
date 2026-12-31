import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { bestMove, clearContext, getEngine, stopEngine } from './api'

function okJson(body) {
  return Promise.resolve({
    ok: true,
    json: () => Promise.resolve(body),
    text: () => Promise.resolve(''),
  })
}

describe('api client', () => {
  beforeEach(() => {
    global.fetch = vi.fn(() => okJson({ ok: 1 }))
  })

  afterEach(() => {
    vi.restoreAllMocks()
  })

  it('bestMove posts the FEN, turn and depth as JSON', async () => {
    await bestMove('fen-here', undefined, 'b', 20)
    const [url, options] = global.fetch.mock.calls[0]
    expect(url).toBe('http://localhost:8000/api/best_move')
    expect(options.method).toBe('POST')
    expect(JSON.parse(options.body)).toEqual({ fen: 'fen-here', turn: 'b', depth: 20 })
  })

  it('stopEngine posts to /api/stop and swallows network errors gracefully', async () => {
    global.fetch = vi.fn(() => okJson({ stopped: true }))
    await expect(stopEngine()).resolves.toEqual({ stopped: true })
    expect(global.fetch.mock.calls[0][0]).toBe('http://localhost:8000/api/stop')
    expect(global.fetch.mock.calls[0][1].method).toBe('POST')

    global.fetch = vi.fn(() => Promise.reject(new Error('network down')))
    await expect(stopEngine()).resolves.toEqual({ stopped: false })
  })

  it('getEngine fetches engine info', async () => {
    global.fetch = vi.fn(() => okJson({ name: 'Stockfish 17', depth: 15 }))
    await expect(getEngine()).resolves.toEqual({ name: 'Stockfish 17', depth: 15 })
    expect(global.fetch.mock.calls[0][0]).toBe('http://localhost:8000/api/engine')
  })

  it('rejects with the response body when the request fails', async () => {
    global.fetch = vi.fn(() =>
      Promise.resolve({ ok: false, text: () => Promise.resolve('boom') })
    )
    await expect(clearContext()).rejects.toThrow('boom')
  })
})
