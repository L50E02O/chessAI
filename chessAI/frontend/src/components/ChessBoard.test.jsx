import { fireEvent, render, screen } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import ChessBoard from './ChessBoard'
import { START_FEN } from '../lib/chess'

describe('ChessBoard', () => {
  it('renders accessible button squares with descriptive ARIA labels', () => {
    render(<ChessBoard fen={START_FEN} />)
    expect(screen.getByRole('button', { name: 'Square e2, white pawn' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Square e4, empty' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Square g8, black knight' })).toBeInTheDocument()
  })

  it('highlights legal target squares, switches friendly selection, and performs click-to-move', () => {
    const onMove = vi.fn()
    render(<ChessBoard fen={START_FEN} onMove={onMove} />)

    const e2 = screen.getByRole('button', { name: 'Square e2, white pawn' })
    const d2 = screen.getByRole('button', { name: 'Square d2, white pawn' })
    const e4 = screen.getByRole('button', { name: 'Square e4, empty' })
    const d4 = screen.getByRole('button', { name: 'Square d4, empty' })

    fireEvent.click(e2)
    expect(e4).toHaveAttribute('data-legal-target', 'true')

    // Clicking another friendly piece switches selection smoothly
    fireEvent.click(d2)
    expect(e4).toHaveAttribute('data-legal-target', 'false')
    expect(d4).toHaveAttribute('data-legal-target', 'true')
    expect(onMove).not.toHaveBeenCalled()

    // Complete legal move d2 -> d4
    fireEvent.click(d4)
    expect(onMove).toHaveBeenCalledWith('d2', 'd4')
  })

  it('opens pawn promotion picker when moving a pawn to the last rank', () => {
    const openPromoFen = '7k/4P3/8/8/8/8/8/4K3 w - - 0 1'
    const onMove = vi.fn()
    render(<ChessBoard fen={openPromoFen} onMove={onMove} />)

    fireEvent.click(screen.getByRole('button', { name: 'Square e7, white pawn' }))
    fireEvent.click(screen.getByRole('button', { name: 'Square e8, empty' }))

    expect(screen.getByRole('dialog', { name: /choose promotion piece/i })).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Promote to Rook' }))
    expect(onMove).toHaveBeenCalledWith('e7', 'e8', 'r')
  })

  it('renders a straight arrow for diagonal moves and a curved arrow only for knight L-moves', () => {
    const { rerender } = render(
      <ChessBoard fen={START_FEN} bestMove="Bc4" bestMoveUci="f1c4" />
    )
    const diagonalArrow = screen.getByTestId('best-move-arrow')
    expect(diagonalArrow).toHaveAttribute('data-arrow-type', 'straight')
    expect(diagonalArrow.getAttribute('d')).toContain(' L ')
    expect(diagonalArrow.getAttribute('d')).not.toContain(' Q ')

    rerender(<ChessBoard fen={START_FEN} bestMove="Nf3" bestMoveUci="g1f3" />)
    const knightArrow = screen.getByTestId('best-move-arrow')
    expect(knightArrow).toHaveAttribute('data-arrow-type', 'curved')
    expect(knightArrow.getAttribute('d')).toContain(' Q ')
  })

  it('renders the best move banner cleanly outside the board grid', () => {
    render(<ChessBoard fen={START_FEN} bestMove="e4" bestMoveUci="e2e4" scoreText="+0.30 White" />)
    const banner = screen.getByTestId('best-move-banner')
    const grid = screen.getByRole('grid', { name: 'Chess board' })
    expect(banner).toBeInTheDocument()
    expect(grid.contains(banner)).toBe(false)
  })

  it('blocks piece selection and moves when disabled is true', () => {
    const onMove = vi.fn()
    render(<ChessBoard fen={START_FEN} onMove={onMove} disabled />)
    const e2 = screen.getByRole('button', { name: 'Square e2, white pawn' })
    const e4 = screen.getByRole('button', { name: 'Square e4, empty' })

    expect(e2).toBeDisabled()
    fireEvent.click(e2)
    expect(e4).toHaveAttribute('data-legal-target', 'false')
    fireEvent.click(e4)
    expect(onMove).not.toHaveBeenCalled()
  })
})
