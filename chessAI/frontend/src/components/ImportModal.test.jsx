import { fireEvent, render, screen } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import ImportModal from './ImportModal'

function setup() {
  const onImport = vi.fn()
  const onClose = vi.fn()
  const utils = render(<ImportModal isOpen onClose={onClose} onImport={onImport} />)
  const textarea = screen.getByLabelText(/fen \/ pgn/i)
  const load = screen.getByRole('button', { name: /load position/i })
  return { ...utils, onImport, onClose, textarea, load }
}

describe('ImportModal', () => {
  it('renders nothing when closed', () => {
    const { container } = render(
      <ImportModal isOpen={false} onClose={() => {}} onImport={() => {}} />
    )
    expect(container).toBeEmptyDOMElement()
  })

  it('renders an accessible modal dialog and closes on Escape or backdrop click', () => {
    const { onClose } = setup()
    const dialog = screen.getByRole('dialog', { name: /import fen or pgn/i })
    expect(dialog).toHaveAttribute('aria-modal', 'true')

    fireEvent.keyDown(document, { key: 'Escape' })
    expect(onClose).toHaveBeenCalledTimes(1)

    fireEvent.click(screen.getByTestId('import-modal-backdrop'))
    expect(onClose).toHaveBeenCalledTimes(2)
  })

  it('imports a valid PGN as a full history and closes', () => {
    const { onImport, onClose, textarea, load } = setup()
    fireEvent.change(textarea, { target: { value: '1. e4 e5 2. Nf3' } })
    fireEvent.click(load)
    expect(onImport).toHaveBeenCalledTimes(1)
    const parsed = onImport.mock.calls[0][0]
    expect(parsed.moves).toEqual(['e4', 'e5', 'Nf3'])
    expect(parsed.fens).toHaveLength(4)
    expect(onClose).toHaveBeenCalled()
  })

  it('shows an error without duplicate Invalid FEN prefix and stays open for invalid input', () => {
    const { onImport, onClose, textarea, load } = setup()
    fireEvent.change(textarea, { target: { value: '8/8/8/8/8/8/8/8 w - - 0 1' } })
    fireEvent.click(load)
    expect(onImport).not.toHaveBeenCalled()
    expect(onClose).not.toHaveBeenCalled()
    const alert = screen.getByRole('alert')
    expect(alert.textContent).toMatch(/^Invalid FEN:/i)
    expect(alert.textContent).not.toMatch(/Invalid FEN:\s*Invalid FEN:/i)
  })

  it('shows a normalization warning for incomplete FENs', () => {
    const { textarea } = setup()
    fireEvent.change(textarea, {
      target: { value: 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR' },
    })
    expect(screen.getByRole('status')).toHaveTextContent(/incomplete fen/i)
  })

  it('resets input and error when reopened', () => {
    const onImport = vi.fn()
    const onClose = vi.fn()
    const { rerender } = render(
      <ImportModal isOpen onClose={onClose} onImport={onImport} />
    )
    const textarea = screen.getByLabelText(/fen \/ pgn/i)
    fireEvent.change(textarea, { target: { value: 'invalid' } })
    fireEvent.click(screen.getByRole('button', { name: /load position/i }))
    expect(screen.getByRole('alert')).toBeInTheDocument()

    rerender(<ImportModal isOpen={false} onClose={onClose} onImport={onImport} />)
    rerender(<ImportModal isOpen onClose={onClose} onImport={onImport} />)

    expect(screen.getByLabelText(/fen \/ pgn/i)).toHaveValue('')
    expect(screen.queryByRole('alert')).not.toBeInTheDocument()
  })

  it('fills the textarea when a preset is chosen', () => {
    const { textarea } = setup()
    fireEvent.click(screen.getByRole('button', { name: /sicilian defense/i }))
    expect(textarea.value).toMatch(/2p5\/4P3/)
  })
})
