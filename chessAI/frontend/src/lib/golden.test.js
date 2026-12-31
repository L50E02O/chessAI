import { describe, expect, it } from 'vitest'
import { Chess } from 'chess.js'
import goldenData from '../../../../tests/fixtures/golden_positions.json'
import {
  formatScoreWithSide,
  getGameOverInfo,
  getPositionStatus,
  parseImport,
  sanitizeAndValidateFen,
  shouldShowBestMove,
} from './chess'

describe('Golden Dataset Positions', () => {
  it('loads the golden dataset with all 21 positions', () => {
    expect(Array.isArray(goldenData.positions)).toBe(true)
    expect(goldenData.positions.length).toBeGreaterThanOrEqual(21)
  })

  for (const pos of goldenData.positions) {
    it(`[${pos.id}] (${pos.category}) validates as expected`, () => {
      const result = sanitizeAndValidateFen(pos.fen)

      if (!pos.valid) {
        expect(result.valid).toBe(false)
        expect(result.errorCode).toBe(pos.expected_error_code)
        expect(result.error).toBeTruthy()
        expect(result.error).not.toMatch(/Invalid FEN:\s*Invalid FEN:/i)

        // parseImport should throw without duplicated Invalid FEN prefix
        if (pos.fen.includes('/')) {
          try {
            parseImport(pos.fen)
            expect.fail('Expected parseImport to throw for invalid FEN')
          } catch (err) {
            expect(err.message).not.toMatch(/Invalid FEN:\s*Invalid FEN:/i)
          }
        }
        return
      }

      expect(result.valid).toBe(true)
      expect(result.fen).toBeTruthy()

      if (pos.sanitized) {
        expect(result.sanitized).toBe(true)
        expect(result.fen).toBe(pos.expected_sanitized_fen)
        expect(result.warnings.length).toBeGreaterThanOrEqual(pos.expected_warnings_min || 1)
      }

      const game = new Chess(result.fen)
      const fenParts = result.fen.split(' ')
      const gameOver = getGameOverInfo(result.fen, game)

      if (pos.expected_turn) {
        expect(game.turn()).toBe(pos.expected_turn)
      }
      if (pos.expected_castling) {
        expect(fenParts[2]).toBe(pos.expected_castling)
      }
      if (pos.expected_en_passant) {
        expect(fenParts[3]).toBe(pos.expected_en_passant)
      }
      if (pos.expected_legal_moves_count != null) {
        expect(game.moves().length).toBe(pos.expected_legal_moves_count)
      }
      if (pos.expected_in_check != null) {
        expect(game.inCheck()).toBe(pos.expected_in_check)
      }

      if (pos.expected_is_draw != null) {
        expect(gameOver.isDraw).toBe(pos.expected_is_draw)
      }
      if (pos.expected_draw_reason) {
        expect(gameOver.isGameOver).toBe(true)
        expect(gameOver.reason).toBe(pos.expected_draw_reason)
        expect(gameOver.winner).toBeNull()
      }

      if (pos.expected_status === 'checkmate') {
        expect(getPositionStatus(result.fen)).toBe('checkmate')
        expect(gameOver.isGameOver).toBe(true)
        expect(gameOver.reason).toBe('checkmate')
        expect(gameOver.winner).toBe(game.turn() === 'w' ? 'b' : 'w')
      } else if (pos.expected_status === 'stalemate') {
        expect(getPositionStatus(result.fen)).toBe('stalemate')
        expect(gameOver.isGameOver).toBe(true)
        expect(gameOver.reason).toBe('stalemate')
      } else if (pos.expected_status === 'ongoing' && !pos.expected_is_draw) {
        expect(getPositionStatus(result.fen)).toBe('ongoing')
        expect(gameOver.isGameOver).toBe(false)
      }

      if (pos.expected_legal_uci_includes) {
        const legalUcis = new Set(
          game.moves({ verbose: true }).map((m) => `${m.from}${m.to}${m.promotion || ''}`)
        )
        for (const uci of pos.expected_legal_uci_includes) {
          expect(legalUcis.has(uci)).toBe(true)
        }
      }

      if (pos.expected_best_uci && pos.expected_best_san) {
        const from = pos.expected_best_uci.slice(0, 2)
        const to = pos.expected_best_uci.slice(2, 4)
        const promotion = pos.expected_best_uci[4]
        const played = game.move({ from, to, promotion })
        expect(played).toBeTruthy()
        expect(played.san).toBe(pos.expected_best_san)
        if (pos.category === 'checkmate_in_one') {
          expect(game.isCheckmate()).toBe(true)
          expect(getPositionStatus(game.fen())).toBe('checkmate')
        }
      }

      if (pos.expected_mate_sign != null && pos.expected_winner_label) {
        const label = formatScoreWithSide({ cp: null, mate: pos.expected_mate_sign })
        expect(label).toContain(pos.expected_winner_label)
        if (pos.expected_mate_sign < 0) {
          expect(label).toBe(`-M${Math.abs(pos.expected_mate_sign)} Black`)
        } else {
          expect(label).toBe(`M${pos.expected_mate_sign} White`)
        }
      }
    })
  }
})

describe('getGameOverInfo draw rules', () => {
  it('detects K vs K, K+B vs K, K+N vs K, and K+B vs K+B same color as insufficient_material', () => {
    const draws = [
      '8/8/8/4k3/8/8/4K3/8 w - - 0 1',
      '8/8/8/4k3/8/3B4/4K3/8 w - - 0 1',
      '8/8/8/4k3/8/1N6/4K3/8 w - - 0 1',
      '8/8/5b2/4k3/8/8/4K3/2B5 w - - 0 1', // c1 & f6 same dark color
    ]
    for (const fen of draws) {
      expect(getGameOverInfo(fen)).toEqual({
        isGameOver: true,
        isDraw: true,
        reason: 'insufficient_material',
        winner: null,
      })
    }
  })

  it('does NOT mark K+B vs K+B on opposite square colors as draw', () => {
    const fen = '8/8/4b3/4k3/8/8/4K3/2B5 w - - 0 1' // c1 dark, e6 light
    expect(getGameOverInfo(fen)).toEqual({
      isGameOver: false,
      isDraw: false,
      reason: null,
      winner: null,
    })
  })

  it('detects 50-move rule when halfmove clock >= 100', () => {
    const fen = '4k3/8/8/8/8/8/R7/4K3 w - - 100 60'
    expect(getGameOverInfo(fen)).toEqual({
      isGameOver: true,
      isDraw: true,
      reason: 'fifty_move_rule',
      winner: null,
    })
  })
})

describe('shouldShowBestMove 4x2 matrix', () => {
  const matrix = [
    ['both', 'w', true],
    ['both', 'b', true],
    ['white', 'w', true],
    ['white', 'b', false],
    ['black', 'w', false],
    ['black', 'b', true],
    ['off', 'w', false],
    ['off', 'b', false],
  ]

  for (const [guidance, turn, expected] of matrix) {
    it(`guidance="${guidance}" with turn="${turn}" -> ${expected}`, () => {
      expect(shouldShowBestMove(guidance, turn)).toBe(expected)
    })
  }
})
