import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { describe, expect, it, vi, beforeEach } from 'vitest'
import App from './App'
import { bestMove, getEngine, clearContext } from './services/api'

vi.mock('./services/api')

describe('App', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    getEngine.mockResolvedValue({ name: 'TestEngine 1.0', depth: 20 })
    bestMove.mockResolvedValue({
      uci: 'e2e4',
      san: 'e4',
      score: { cp: 50, mate: null },
      score_text: '+0.50',
      lines: [{ rank: 1, move: 'e4', depth: 15, nps: '1M nps', continuation: 'e4 e5' }],
    })
    clearContext.mockResolvedValue({ ok: true })
  })

  it('renders ChessAI branding, start position, and real engine name', async () => {
    render(<App />)
    expect(screen.getByRole('heading', { name: 'ChessAI' })).toBeInTheDocument()
    expect(screen.getByText(/Ready/i)).toBeInTheDocument()
    expect(screen.queryByText(/Chess Vision Fast/i)).not.toBeInTheDocument()
    expect(screen.queryByText(/Threads: 4/i)).not.toBeInTheDocument()

    await waitFor(() => {
      expect(screen.getByText(/TestEngine 1.0/i)).toBeInTheDocument()
    })
  })

  it('switches cleanly between Stockfish, AI, and Hybrid modes', () => {
    render(<App />)
    const stockfishTab = screen.getByRole('tab', { name: 'Stockfish' })
    const aiTab = screen.getByRole('tab', { name: 'AI' })
    const hybridTab = screen.getByRole('tab', { name: 'Hybrid' })

    expect(hybridTab).toHaveAttribute('aria-selected', 'true')

    fireEvent.click(aiTab)
    expect(aiTab).toHaveAttribute('aria-selected', 'true')
    expect(screen.getByRole('region', { name: 'AI Coach' })).toBeInTheDocument()
    expect(screen.queryByRole('region', { name: 'Stockfish Evaluation' })).not.toBeInTheDocument()

    fireEvent.click(stockfishTab)
    expect(stockfishTab).toHaveAttribute('aria-selected', 'true')
    expect(screen.getByRole('region', { name: 'Stockfish Evaluation' })).toBeInTheDocument()
    expect(screen.queryByRole('region', { name: 'AI Coach' })).not.toBeInTheDocument()
  })

  it('importing a PGN enables Previous move and clickable move log', async () => {
    render(<App />)
    fireEvent.click(screen.getByRole('button', { name: /import fen \/ pgn/i }))
    const textarea = screen.getByLabelText(/fen \/ pgn/i)
    fireEvent.change(textarea, { target: { value: '1. e4 e5 2. Nf3 Nc6' } })
    fireEvent.click(screen.getByRole('button', { name: /load position/i }))

    expect(await screen.findByRole('button', { name: 'e4' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Nc6' })).toBeInTheDocument()

    const prevBtn = screen.getByTitle('Previous move')
    expect(prevBtn).not.toBeDisabled()
  })

  it('clicking Analyze shows returned best move and accurate Black mate label', async () => {
    bestMove.mockResolvedValueOnce({
      uci: 'd8h4',
      san: 'Qh4#',
      score: { cp: null, mate: -1 },
      score_text: '-M1',
      lines: [{ rank: 1, move: 'Qh4#', depth: 15, continuation: 'Qh4#' }],
    })

    render(<App />)
    fireEvent.click(screen.getByRole('button', { name: /analyze/i }))

    await waitFor(() => {
      expect(bestMove).toHaveBeenCalled()
    })

    expect(await screen.findByText('1. Qh4#')).toBeInTheDocument()
    expect(screen.getByTestId('score-badge')).toHaveTextContent('-M1 Black')
  })

  it('opens AdvancedSettingsDrawer with BYOK consent unchecked by default', () => {
    render(<App />)
    fireEvent.click(screen.getByRole('button', { name: /^settings$/i }))

    expect(screen.getByRole('dialog', { name: /advanced settings/i })).toBeInTheDocument()
    const checkbox = screen.getByRole('checkbox', { name: /remember api key/i })
    expect(checkbox).not.toBeChecked()
  })
})
