import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { describe, expect, it, vi, beforeEach } from 'vitest'
import App from './App'
import { bestMove, getEngine, clearContext, stopEngine } from './services/api'

vi.mock('./services/api')

describe('App', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    window.localStorage.clear()
    document.documentElement.classList.remove('dark')
    getEngine.mockResolvedValue({ name: 'TestEngine 1.0', depth: 20 })
    bestMove.mockResolvedValue({
      uci: 'e2e4',
      san: 'e4',
      score: { cp: 50, mate: null },
      score_text: '+0.50',
      lines: [{ rank: 1, move: 'e4', depth: 15, nps: '1M nps', continuation: 'e4 e5' }],
    })
    clearContext.mockResolvedValue({ ok: true })
    stopEngine.mockResolvedValue({ ok: true })
  })

  it('renders ChessAI branding, start position, real engine name, and Clear only (no OCR Upload or Export PGN)', async () => {
    render(<App />)
    expect(screen.getByRole('heading', { name: 'ChessAI' })).toBeInTheDocument()
    expect(screen.getByTestId('engine-status')).toHaveTextContent(/Ready/i)
    expect(screen.getByRole('button', { name: /^clear$/i })).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /ocr upload/i })).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /export pgn/i })).not.toBeInTheDocument()
    expect(screen.queryByText(/Chess Vision Fast/i)).not.toBeInTheDocument()

    await waitFor(() => {
      expect(screen.getByText(/TestEngine 1.0/i)).toBeInTheDocument()
    })
  })

  it('switches cleanly between Stockfish, AI, and Hybrid modes and hides Analyze/Stockfish in AI mode', async () => {
    render(<App />)
    const stockfishTab = screen.getByRole('tab', { name: 'Stockfish' })
    const aiTab = screen.getByRole('tab', { name: 'AI' })
    const hybridTab = screen.getByRole('tab', { name: 'Hybrid' })

    expect(hybridTab).toHaveAttribute('aria-selected', 'true')
    expect(screen.getByTestId('analyze-stop-button')).toBeInTheDocument()

    // Trigger analysis first so banner exists
    fireEvent.click(screen.getByTestId('analyze-stop-button'))
    expect(await screen.findByTestId('best-move-banner')).toBeInTheDocument()

    // Switching to AI mode stops/clears Stockfish and hides Analyze button + banner
    fireEvent.click(aiTab)
    expect(aiTab).toHaveAttribute('aria-selected', 'true')
    expect(stopEngine).toHaveBeenCalled()
    expect(screen.getByRole('region', { name: 'AI Coach' })).toBeInTheDocument()
    expect(screen.queryByRole('region', { name: 'Stockfish Evaluation' })).not.toBeInTheDocument()
    expect(screen.queryByTestId('analyze-stop-button')).not.toBeInTheDocument()
    expect(screen.queryByTestId('best-move-banner')).not.toBeInTheDocument()

    fireEvent.click(stockfishTab)
    expect(stockfishTab).toHaveAttribute('aria-selected', 'true')
    expect(screen.getByRole('region', { name: 'Stockfish Evaluation' })).toBeInTheDocument()
    expect(screen.queryByRole('region', { name: 'AI Coach' })).not.toBeInTheDocument()
    expect(screen.getByTestId('analyze-stop-button')).toBeInTheDocument()
  })

  it('toggles EN / ES language and persists to localStorage', () => {
    render(<App />)
    expect(screen.getByRole('button', { name: /import fen \/ pgn/i })).toBeInTheDocument()

    fireEvent.click(screen.getByRole('button', { name: 'ES' }))
    expect(screen.getByRole('button', { name: /importar fen \/ pgn/i })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: /^limpiar$/i })).toBeInTheDocument()
    expect(screen.getByTestId('analyze-stop-button')).toHaveTextContent('Analizar')
    expect(window.localStorage.getItem('chessai:locale')).toBe('es')

    fireEvent.click(screen.getByRole('button', { name: 'EN' }))
    expect(screen.getByRole('button', { name: /import fen \/ pgn/i })).toBeInTheDocument()
  })

  it('toggles Dark Mode class on documentElement and persists to localStorage', () => {
    render(<App />)
    const themeBtn = screen.getByRole('button', { name: /toggle theme/i })
    expect(document.documentElement.classList.contains('dark')).toBe(false)

    fireEvent.click(themeBtn)
    expect(document.documentElement.classList.contains('dark')).toBe(true)
    expect(window.localStorage.getItem('chessai:theme')).toBe('dark')

    fireEvent.click(themeBtn)
    expect(document.documentElement.classList.contains('dark')).toBe(false)
    expect(window.localStorage.getItem('chessai:theme')).toBe('light')
  })

  it('uses unified Analyze / Stop button that cancels running analysis and sets status to Stopped', async () => {
    let resolvePending
    bestMove.mockImplementationOnce(
      (_fen, signal) =>
        new Promise((resolve, reject) => {
          resolvePending = resolve
          signal?.addEventListener('abort', () => {
            const err = new Error('Aborted')
            err.name = 'AbortError'
            reject(err)
          })
        })
    )

    render(<App />)
    const btn = screen.getByTestId('analyze-stop-button')
    expect(btn).toHaveTextContent('Analyze')

    fireEvent.click(btn)
    expect(btn).toHaveTextContent('Stop')
    expect(screen.getByTestId('engine-status')).toHaveTextContent(/Analyzing \(depth 15\)/i)

    fireEvent.click(btn)
    expect(stopEngine).toHaveBeenCalled()
    expect(btn).toHaveTextContent('Analyze')
    expect(screen.getByTestId('engine-status')).toHaveTextContent('Stopped')

    if (resolvePending) resolvePending(null)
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
    fireEvent.click(screen.getByTestId('analyze-stop-button'))

    await waitFor(() => {
      expect(bestMove).toHaveBeenCalled()
    })

    expect(await screen.findByText('1. Qh4#')).toBeInTheDocument()
    expect(screen.getByTestId('score-badge')).toHaveTextContent('-M1 Black')
  })

  it('opens AdvancedSettingsDrawer with BYOK consent unchecked and Best Move Guidance selector', async () => {
    render(<App />)

    // Run analysis so best-move-banner appears
    fireEvent.click(screen.getByTestId('analyze-stop-button'))
    expect(await screen.findByTestId('best-move-banner')).toBeInTheDocument()

    fireEvent.click(screen.getByRole('button', { name: /^settings$/i }))
    expect(screen.getByRole('dialog', { name: /advanced settings/i })).toBeInTheDocument()

    const checkbox = screen.getByRole('checkbox', { name: /remember api key/i })
    expect(checkbox).not.toBeChecked()

    // Change Best Move Guidance to 'black' while it is White's turn -> hides banner & arrow
    const guidanceSelect = screen.getByLabelText(/best move guidance/i)
    expect(guidanceSelect).toHaveValue('both')
    fireEvent.change(guidanceSelect, { target: { value: 'black' } })

    expect(screen.queryByTestId('best-move-banner')).not.toBeInTheDocument()
    expect(screen.queryByTestId('best-move-arrow')).not.toBeInTheDocument()
    expect(window.localStorage.getItem('chessai:bestMoveGuidance')).toBe('black')
  })

  it('displays game-over banner and blocks board moves on stalemate', async () => {
    render(<App />)
    fireEvent.click(screen.getByRole('button', { name: /import fen \/ pgn/i }))
    const textarea = screen.getByLabelText(/fen \/ pgn/i)
    fireEvent.change(textarea, {
      target: { value: '7k/5Q2/6K1/8/8/8/8/8 b - - 0 1' },
    })
    fireEvent.click(screen.getByRole('button', { name: /load position/i }))

    const banner = await screen.findByTestId('game-over-banner')
    expect(banner).toHaveTextContent('Draw — Stalemate')
    expect(screen.getByTestId('analyze-stop-button')).toBeDisabled()
    expect(screen.getByRole('button', { name: 'Square h8, black king' })).toBeDisabled()

    // Verify Spanish translation of stalemate banner
    fireEvent.click(screen.getByRole('button', { name: 'ES' }))
    expect(screen.getByTestId('game-over-banner')).toHaveTextContent('Tablas — Rey ahogado')
  })
})
