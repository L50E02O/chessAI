import { describe, expect, it } from 'vitest'
import { validateAiResponseMoves } from './moveValidator'
import { START_FEN } from './chess'

describe('validateAiResponseMoves', () => {
  it('validates legal SAN and UCI moves from the starting position', () => {
    const text = 'Recommended openings are e4, Nf3, or in UCI notation d2d4 and g1f3.'
    const res = validateAiResponseMoves(text, START_FEN)
    expect(res.legalMoves).toEqual(['e4', 'Nf3', 'd2d4', 'g1f3'])
    expect(res.illegalMoves).toEqual([])
    expect(res.hasIllegal).toBe(false)
  })

  it('flags illegal SAN and UCI moves', () => {
    const text = 'You could try e4, or hallucinated moves like Qh5, Ke2, e2e5, and O-O.'
    const res = validateAiResponseMoves(text, START_FEN)
    expect(res.legalMoves).toEqual(['e4'])
    expect(res.illegalMoves).toEqual(['Qh5', 'Ke2', 'e2e5', 'O-O'])
    expect(res.hasIllegal).toBe(true)
  })

  it('validates castling, promotion, and checkmate moves', () => {
    const castlingFen = 'r3k2r/8/8/8/8/8/8/R3K2R w KQkq - 0 1'
    const castlingRes = validateAiResponseMoves('Play O-O or O-O-O to safeguard the king.', castlingFen)
    expect(castlingRes.legalMoves).toEqual(['O-O', 'O-O-O'])
    expect(castlingRes.hasIllegal).toBe(false)

    const promoFen = '8/4P1k1/8/8/8/8/8/4K3 w - - 0 1'
    const promoRes = validateAiResponseMoves('Promote with e8=Q or e7e8n.', promoFen)
    expect(promoRes.legalMoves).toEqual(['e8=Q', 'e7e8n'])
    expect(promoRes.hasIllegal).toBe(false)

    const mateFen = '3r2k1/5ppp/8/8/8/8/5PPP/6K1 b - - 0 1'
    const mateRes = validateAiResponseMoves('Black wins immediately with Rd1#!', mateFen)
    expect(mateRes.legalMoves).toEqual(['Rd1#'])
    expect(mateRes.hasIllegal).toBe(false)
  })

  it('avoids false positives on normal English and Spanish prose and square references', () => {
    const prose =
      'White has a strong knight on f3 and a bishop at c4 controlling the weak square d5. ' +
      'En español, el caballo en f6 y la casilla e5 son claves para el centro.'
    const res = validateAiResponseMoves(prose, START_FEN)
    expect(res.legalMoves).toEqual([])
    expect(res.illegalMoves).toEqual([])
    expect(res.hasIllegal).toBe(false)
  })

  it('ignores FEN strings embedded in AI text', () => {
    const text = `Current FEN is ${START_FEN}. Best move is Nf3.`
    const res = validateAiResponseMoves(text, START_FEN)
    expect(res.legalMoves).toEqual(['Nf3'])
    expect(res.illegalMoves).toEqual([])
  })

  it('returns empty result safely on invalid FEN or empty text', () => {
    expect(validateAiResponseMoves('Play e4', 'not-a-fen')).toEqual({
      legalMoves: [],
      illegalMoves: [],
      hasIllegal: false,
    })
    expect(validateAiResponseMoves('', START_FEN)).toEqual({
      legalMoves: [],
      illegalMoves: [],
      hasIllegal: false,
    })
  })
})
