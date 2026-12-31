import { describe, expect, it } from 'vitest'
import { buildCoachPayload } from './coachContext'
import { START_FEN } from './chess'

describe('buildCoachPayload', () => {
  const sampleStockfish = {
    scoreText: '+0.45 White',
    bestMoveSan: 'Nf3',
    bestMoveUci: 'g1f3',
    lines: [
      { rank: 1, move: 'Nf3', uci: 'g1f3', score_text: '+0.45', continuation: 'Nc6 Bb5' },
    ],
  }

  it('builds Hybrid payload with FEN, turn, last 12 SAN moves, game status, footer, and Stockfish context', () => {
    const moves = [
      'e4', 'e5', 'Nf3', 'Nc6', 'Bb5', 'a6',
      'Ba4', 'Nf6', 'O-O', 'Be7', 'Re1', 'b5',
      'Bb3', 'd6', 'c3', 'O-O',
    ]

    const payload = buildCoachPayload({
      fen: START_FEN,
      turn: 'w',
      historyMoves: moves,
      gameOverInfo: { isGameOver: false, isDraw: false, reason: null, winner: null },
      mode: 'hybrid',
      stockfishContext: sampleStockfish,
      locale: 'en',
      userMessage: 'What is the best plan here?',
    })

    expect(payload.language).toBe('en')
    expect(payload.recentMoves).toHaveLength(12)
    expect(payload.recentMoves[0]).toBe('Bb5')
    expect(payload.recentMoves[11]).toBe('O-O')
    expect(payload.gameStatus).toBe('ongoing')
    expect(payload.stockfishContext).toMatchObject({
      scoreText: '+0.45 White',
      bestMoveSan: 'Nf3',
      bestMoveUci: 'g1f3',
    })
    expect(payload.systemPrompt).toContain(START_FEN)
    expect(payload.systemPrompt).toContain('Stockfish')
    expect(payload.systemPrompt).toContain('Nf3')
    expect(payload.systemPrompt).toContain('+0.45 White')
    expect(payload.userMessage).toContain('What is the best plan here?')
    expect(payload.userMessage).toContain(
      `[Board FEN: ${START_FEN} | Turn: White | Mode: hybrid | Lang: en]`
    )
  })

  it('excludes Stockfish completely in AI mode', () => {
    const payload = buildCoachPayload({
      fen: START_FEN,
      turn: 'b',
      historyMoves: ['e4'],
      gameOverInfo: { isGameOver: false, isDraw: false, reason: null, winner: null },
      mode: 'ai',
      stockfishContext: sampleStockfish,
      locale: 'en',
      userMessage: 'How should Black respond?',
    })

    expect(payload.stockfishContext).toBeNull()
    expect(payload.systemPrompt).not.toMatch(/stockfish/i)
    expect(payload.systemPrompt).not.toContain('+0.45')
    expect(payload.userMessage).toContain(
      `[Board FEN: ${START_FEN} | Turn: Black | Mode: ai | Lang: en]`
    )
  })

  it('supports Spanish locale and terminal game status', () => {
    const checkmateFen = '3R2k1/5ppp/8/8/8/8/5PPP/6K1 b - - 1 1'
    const payload = buildCoachPayload({
      fen: checkmateFen,
      turn: 'b',
      historyMoves: ['Rd8#'],
      gameOverInfo: { isGameOver: true, isDraw: false, reason: 'checkmate', winner: 'w' },
      mode: 'ai',
      stockfishContext: null,
      locale: 'es',
      userMessage: 'Hola',
    })

    expect(payload.language).toBe('es')
    expect(payload.gameStatus).toBe('checkmate (White wins)')
    expect(payload.systemPrompt).toContain('español')
    expect(payload.systemPrompt).toContain('checkmate (White wins)')
    expect(payload.userMessage).toContain(
      `[Board FEN: ${checkmateFen} | Turn: Black | Mode: ai | Lang: es]`
    )
  })
})
