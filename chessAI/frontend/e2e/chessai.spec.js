import { test, expect } from '@playwright/test'

const START_FEN = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1'
const BLACK_MATE_IN_1_FEN = '3r2k1/5ppp/8/8/8/8/5PPP/6K1 b - - 0 1'
const OPPOSITE_CHECK_FEN = '4k3/4Q3/8/8/8/8/8/4K3 w - - 0 1'
const INCOMPLETE_E4_FEN = 'rnbqkbnr/pppppppp/8/8/4P3/8/PPPP1PPP/RNBQKBNR'
const NORMALIZED_INCOMPLETE_E4_FEN = 'rnbqkbnr/pppppppp/8/8/4P3/8/PPPP1PPP/RNBQKBNR w - - 0 1'
const STALEMATE_FEN = '7k/5Q2/6K1/8/8/8/8/8 b - - 0 1'
const INSUFFICIENT_K_VS_K_FEN = '8/8/8/4k3/8/8/4K3/8 w - - 0 1'

const DUMMY_KEY = 'sk-test-secret-12345'
const OPENROUTER_INVALID_KEY = 'sk-or-v1-invalid-secret-99999'

async function mockDefaultBackend(page) {
  await page.route('**/api/engine', async (route) => {
    await route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({ name: 'Stockfish 17 NNUE' }),
    })
  })

  await page.route('**/api/clear_context', async (route) => {
    await route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({ ok: true }),
    })
  })

  await page.route('**/api/stop', async (route) => {
    await route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({ ok: true }),
    })
  })

  await page.route('**/api/best_move', async (route) => {
    const body = route.request().postDataJSON() || {}
    if (body.fen === BLACK_MATE_IN_1_FEN) {
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          uci: 'd8d1',
          san: 'Rd1#',
          score: { cp: null, mate: -1 },
          score_text: '-M1',
          lines: [
            {
              rank: 1,
              move: 'Rd1#',
              uci: 'd8d1',
              score_text: '-M1',
              depth: 15,
              continuation: 'Rd1#',
            },
          ],
        }),
      })
      return
    }

    const turn = typeof body.fen === 'string' ? body.fen.split(' ')[1] : 'w'
    if (turn === 'b') {
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          uci: 'e7e5',
          san: 'e5',
          score: { cp: 24, mate: null },
          score_text: '+0.24',
          lines: [
            {
              rank: 1,
              move: 'e5',
              uci: 'e7e5',
              score_text: '+0.24',
              depth: 15,
              nps: '1.1M nps',
              continuation: 'e5 Nf3 Nc6',
            },
          ],
        }),
      })
      return
    }

    await route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({
        uci: 'e2e4',
        san: 'e4',
        score: { cp: 32, mate: null },
        score_text: '+0.32',
        lines: [
          {
            rank: 1,
            move: 'e4',
            uci: 'e2e4',
            score_text: '+0.32',
            depth: 15,
            nps: '1.2M nps',
            continuation: 'e4 e5 Nf3 Nc6',
          },
          {
            rank: 2,
            move: 'd4',
            uci: 'd2d4',
            score_text: '+0.28',
            depth: 15,
            nps: '1.2M nps',
            continuation: 'd4 d5 c4 e6',
          },
        ],
      }),
    })
  })
}

async function configureProvider(
  page,
  { provider = 'openai', apiKey = DUMMY_KEY, model = 'gpt-4o-mini', persist = false } = {}
) {
  await page.getByRole('button', { name: 'Settings', exact: true }).click()
  const dialog = page.getByRole('dialog', { name: 'Advanced Settings' })
  await expect(dialog).toBeVisible()

  await dialog.locator('#ai-provider-select').selectOption(provider)
  await dialog.locator('#ai-api-key').fill(apiKey)

  if (persist) {
    await dialog.getByLabel('Remember API key in this browser (localStorage)').check()
  }

  if (model) {
    await dialog.locator('#ai-manual-model').fill(model)
  }

  await dialog.getByRole('button', { name: 'Done' }).click()
  await expect(dialog).toBeHidden()
}

test.describe('ChessAI E2E Suite', () => {
  test('1. Error 401 OpenRouter hygiene, no raw JSON/secrets, no empty assistant bubble', async ({
    page,
  }) => {
    const consoleErrors = []
    page.on('console', (msg) => {
      if (msg.type() === 'error') consoleErrors.push(msg.text())
    })

    await mockDefaultBackend(page)
    await page.route('**/api/ai/chat/stream', async (route) => {
      await route.fulfill({
        status: 401,
        contentType: 'application/json',
        body: JSON.stringify({
          error: {
            message: 'Invalid OPENAI_API_KEY',
            metadata: { provider: 'openrouter' },
          },
          user_id: 'usr_123',
        }),
      })
    })

    await page.goto('/')
    await configureProvider(page, {
      provider: 'openrouter',
      apiKey: OPENROUTER_INVALID_KEY,
      model: 'openai/gpt-4o-mini',
    })

    const chatInput = page.locator('#ai-chat-input')
    await chatInput.fill('Explain this opening')
    await page.getByRole('button', { name: 'Send' }).click()

    const chatSection = page.getByRole('region', { name: 'Hybrid Coach (Stockfish + AI)' })
    const errorAlert = chatSection.getByRole('alert')
    await expect(errorAlert).toBeVisible()
    await expect(errorAlert).toContainText(/API key is invalid or does not match OpenRouter/i)

    // No raw JSON, env vars, user_id, or secret key in UI
    const bodyText = await page.locator('body').innerText()
    expect(bodyText).not.toContain('OPENAI_API_KEY')
    expect(bodyText).not.toContain('user_id')
    expect(bodyText).not.toContain('usr_123')
    expect(bodyText).not.toContain('"metadata"')
    expect(bodyText).not.toContain(OPENROUTER_INVALID_KEY)

    // No empty assistant message bubble rendered above the error
    await expect(chatSection.locator('.rounded-bl-sm')).toHaveCount(0)

    // Captured console.error never contains the full secret key
    for (const errText of consoleErrors) {
      expect(errText).not.toContain(OPENROUTER_INVALID_KEY)
    }
  })

  test('2. Stockfish immediate invalidation and stale response discard on board move', async ({
    page,
  }) => {
    await mockDefaultBackend(page)

    let holdNextStartFen = false
    let releaseStaleResponse = null
    let staleRequestIntercepted = null
    const staleRequestPromise = new Promise((resolve) => {
      staleRequestIntercepted = resolve
    })

    await page.route('**/api/best_move', async (route) => {
      const body = route.request().postDataJSON() || {}
      if (holdNextStartFen && body.fen === START_FEN) {
        holdNextStartFen = false
        staleRequestIntercepted()
        await new Promise((resolve) => {
          releaseStaleResponse = resolve
        })
        await route.fulfill({
          status: 200,
          contentType: 'application/json',
          body: JSON.stringify({
            uci: 'g1f3',
            san: 'Nf3',
            score: { cp: 45, mate: null },
            score_text: '+0.45',
            lines: [
              {
                rank: 1,
                move: 'Nf3',
                uci: 'g1f3',
                score_text: '+0.45',
                depth: 15,
                continuation: 'Nf3 d5',
              },
            ],
          }),
        })
        return
      }
      await route.fallback()
    })

    await page.goto('/')
    await page.getByRole('tab', { name: 'Stockfish' }).click()

    // First analyze starting position -> banner + arrow visible
    await page.getByTestId('analyze-stop-button').click()
    await expect(page.getByTestId('best-move-banner')).toBeVisible()
    await expect(page.getByTestId('best-move-banner')).toContainText('e4')
    await expect(page.getByTestId('best-move-arrow')).toHaveCount(1)

    // Turn off auto-analyze so moving e2->e4 does not trigger a second analysis,
    // allowing us to verify the stale response for START_FEN is strictly discarded.
    await page.getByLabel('Auto-analyze').uncheck()

    // Start a delayed analysis for the OLD FEN (START_FEN)
    holdNextStartFen = true
    const staleHttpResponse = page.waitForResponse(
      (res) => res.url().includes('/api/best_move') && res.status() === 200
    )
    await page.getByTestId('analyze-stop-button').click()
    await staleRequestPromise

    // Play e2 -> e4 while the old FEN request is still in flight
    await page.locator('[data-square="e2"]').click()
    await page.locator('[data-square="e4"]').click()

    // Immediately invalidated: banner and arrow disappear synchronously
    await expect(page.getByTestId('best-move-banner')).toHaveCount(0)
    await expect(page.getByTestId('best-move-arrow')).toHaveCount(0)
    await expect(page.locator('#workspace-fen-input')).toHaveValue(/4P3/)

    // Now resolve the delayed response for the OLD FEN and wait for the browser to receive it
    releaseStaleResponse()
    await staleHttpResponse

    // Stale response for OLD FEN must be discarded (never overwrites the new position)
    await expect(page.getByTestId('best-move-banner')).toHaveCount(0)
    await expect(page.getByTestId('best-move-arrow')).toHaveCount(0)
    const evalSection = page.getByRole('region', { name: 'Stockfish Evaluation' })
    await expect(evalSection).not.toContainText('Nf3')
  })

  test('3. Switching from Stockfish to AI mode stops engine, clears overlays, and hides Analyze/Stop', async ({
    page,
  }) => {
    let stopCalls = 0
    let bestMoveCalls = 0

    await mockDefaultBackend(page)
    await page.route('**/api/stop', async (route) => {
      stopCalls += 1
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({ ok: true }),
      })
    })
    await page.route('**/api/best_move', async (route) => {
      bestMoveCalls += 1
      await route.fallback()
    })

    await page.goto('/')
    await page.getByRole('tab', { name: 'Stockfish' }).click()

    await page.getByTestId('analyze-stop-button').click()
    await expect(page.getByTestId('best-move-banner')).toBeVisible()
    await expect(page.getByTestId('best-move-arrow')).toHaveCount(1)

    const callsBeforeSwitch = bestMoveCalls

    // Switch to AI mode
    await page.getByRole('tab', { name: 'AI', exact: true }).click()

    await expect.poll(() => stopCalls).toBeGreaterThanOrEqual(1)
    await expect(page.getByTestId('best-move-banner')).toHaveCount(0)
    await expect(page.getByTestId('best-move-arrow')).toHaveCount(0)
    await expect(page.getByTestId('analyze-stop-button')).toHaveCount(0)

    // Move a piece in AI mode -> still no Stockfish overlays or engine requests
    await page.locator('[data-square="e2"]').click()
    await page.locator('[data-square="e4"]').click()
    await expect(page.locator('#workspace-fen-input')).toHaveValue(/4P3/)
    await expect(page.getByTestId('best-move-banner')).toHaveCount(0)
    await expect(page.getByTestId('best-move-arrow')).toHaveCount(0)
    expect(bestMoveCalls).toBe(callsBeforeSwitch)
  })

  test('4. Best Move Guidance (White only / Black only / Off) and reload persistence', async ({
    page,
  }) => {
    await mockDefaultBackend(page)
    await page.goto('/')
    await page.getByRole('tab', { name: 'Stockfish' }).click()

    // Configure Best Move Guidance -> White only
    await page.getByRole('button', { name: 'Settings', exact: true }).click()
    const drawer = page.getByRole('dialog', { name: 'Advanced Settings' })
    await drawer.locator('#best-move-guidance-select').selectOption('white')
    await drawer.getByRole('button', { name: 'Done' }).click()
    await expect(drawer).toBeHidden()

    // White's turn -> Best Move visible
    await page.getByTestId('analyze-stop-button').click()
    await expect(page.getByTestId('best-move-banner')).toBeVisible()
    await expect(page.getByTestId('best-move-banner')).toContainText('e4')
    await expect(page.getByTestId('best-move-arrow')).toHaveCount(1)

    // Play e2 -> e4 (Black's turn) -> Best Move hidden on Black's turn even after analysis completes
    const blackResponse = page.waitForResponse(
      (res) => res.url().includes('/api/best_move') && res.status() === 200
    )
    await page.locator('[data-square="e2"]').click()
    await page.locator('[data-square="e4"]').click()
    await blackResponse

    const evalSection = page.getByRole('region', { name: 'Stockfish Evaluation' })
    await expect(evalSection).toContainText('1. e5')
    await expect(page.getByTestId('best-move-banner')).toHaveCount(0)
    await expect(page.getByTestId('best-move-arrow')).toHaveCount(0)

    // Reload page -> verify White only persisted in localStorage and Settings UI
    await page.reload()
    const persistedGuidance = await page.evaluate(() =>
      localStorage.getItem('chessai:bestMoveGuidance')
    )
    expect(persistedGuidance).toBe('white')

    await page.getByRole('button', { name: 'Settings', exact: true }).click()
    await expect(drawer.locator('#best-move-guidance-select')).toHaveValue('white')

    // Switch to Black only -> hidden on White's turn, visible on Black's turn
    await drawer.locator('#best-move-guidance-select').selectOption('black')
    await drawer.getByRole('button', { name: 'Done' }).click()

    await page.getByTestId('analyze-stop-button').click()
    await expect(evalSection).toContainText('1. e4')
    await expect(page.getByTestId('best-move-banner')).toHaveCount(0)

    const blackOnlyResponse = page.waitForResponse(
      (res) => res.url().includes('/api/best_move') && res.status() === 200
    )
    await page.locator('[data-square="e2"]').click()
    await page.locator('[data-square="e4"]').click()
    await blackOnlyResponse
    await expect(page.getByTestId('best-move-banner')).toBeVisible()
    await expect(page.getByTestId('best-move-banner')).toContainText('e5')

    // Switch to Off -> hidden on both Black's turn and White's turn
    await page.getByRole('button', { name: 'Settings', exact: true }).click()
    await drawer.locator('#best-move-guidance-select').selectOption('off')
    await drawer.getByRole('button', { name: 'Done' }).click()

    await expect(page.getByTestId('best-move-banner')).toHaveCount(0)
    await expect(page.getByTestId('best-move-arrow')).toHaveCount(0)

    // Play e7 -> e5 (back to White's turn) -> still hidden
    const whiteOffResponse = page.waitForResponse(
      (res) => res.url().includes('/api/best_move') && res.status() === 200
    )
    await page.locator('[data-square="e7"]').click()
    await page.locator('[data-square="e5"]').click()
    await whiteOffResponse
    await expect(page.getByTestId('best-move-banner')).toHaveCount(0)
    await expect(page.getByTestId('best-move-arrow')).toHaveCount(0)
  })

  test('5. Auto-analyze toggle persistence and unified Analyze / Stop button', async ({ page }) => {
    let bestMoveCalls = 0
    let stopCalls = 0
    let releaseDelayedBestMove = null

    await mockDefaultBackend(page)
    await page.route('**/api/stop', async (route) => {
      stopCalls += 1
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({ ok: true }),
      })
    })
    await page.route('**/api/best_move', async (route) => {
      bestMoveCalls += 1
      await new Promise((resolve) => {
        releaseDelayedBestMove = resolve
      })
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          uci: 'e7e5',
          san: 'e5',
          score: { cp: 15, mate: null },
          score_text: '+0.15',
          lines: [{ rank: 1, move: 'e5', uci: 'e7e5', score_text: '+0.15', depth: 15 }],
        }),
      })
    })

    await page.goto('/')
    const autoAnalyzeCheckbox = page.getByLabel('Auto-analyze')
    await expect(autoAnalyzeCheckbox).toBeChecked()

    // Turn OFF Auto-analyze and reload to verify persistence
    await autoAnalyzeCheckbox.uncheck()
    await expect(autoAnalyzeCheckbox).not.toBeChecked()

    await page.reload()
    await expect(page.getByLabel('Auto-analyze')).not.toBeChecked()
    const storedAuto = await page.evaluate(() => localStorage.getItem('chessai:autoAnalyze'))
    expect(storedAuto).toBe('false')

    // Make a move -> /api/best_move must NOT be automatically called
    await page.locator('[data-square="e2"]').click()
    await page.locator('[data-square="e4"]').click()
    await expect(page.locator('#workspace-fen-input')).toHaveValue(/4P3/)
    expect(bestMoveCalls).toBe(0)

    // Click unified Analyze button -> same button transitions to Stop
    const analyzeStopBtn = page.getByTestId('analyze-stop-button')
    await expect(analyzeStopBtn).toHaveText(/Analyze/)
    await analyzeStopBtn.click()
    await expect(analyzeStopBtn).toHaveText(/Stop/)
    expect(bestMoveCalls).toBe(1)

    // Click Stop -> calls POST /api/stop, button returns to Analyze, status becomes Stopped/Ready
    await analyzeStopBtn.click()
    await expect.poll(() => stopCalls).toBeGreaterThanOrEqual(1)
    await expect(analyzeStopBtn).toHaveText(/Analyze/)
    await expect(page.getByTestId('engine-status')).toHaveText(/Stopped|Ready/)

    if (releaseDelayedBestMove) releaseDelayedBestMove()
  })

  test('6. Action bar cleanup removes OCR Upload & Export PGN while keeping Clear and Orientation selector', async ({
    page,
  }) => {
    await mockDefaultBackend(page)
    await page.goto('/')

    // OCR Upload and Export PGN must not exist in DOM
    await expect(page.getByRole('button', { name: /OCR Upload/i })).toHaveCount(0)
    await expect(page.getByRole('button', { name: /Export PGN/i })).toHaveCount(0)

    // Board orientation selector is visible and functional
    const orientationSelect = page.getByLabel('Board Orientation')
    await expect(orientationSelect).toBeVisible()
    await expect(orientationSelect).toHaveValue('auto')

    const squares = page.locator('[role="grid"] button[data-square]')
    await orientationSelect.selectOption('back')
    await expect(squares.first()).toHaveAttribute('data-square', 'h1')

    await orientationSelect.selectOption('front')
    await expect(squares.first()).toHaveAttribute('data-square', 'a8')

    // Clear button is visible and functional
    await page.locator('[data-square="e2"]').click()
    await page.locator('[data-square="e4"]').click()
    await expect(page.locator('#workspace-fen-input')).toHaveValue(/4P3/)

    const clearButton = page.getByRole('button', { name: 'Clear', exact: true })
    await expect(clearButton).toBeVisible()
    await clearButton.click()
    await expect(page.locator('#workspace-fen-input')).toHaveValue(START_FEN)
  })

  test('7. i18n (EN / ES) and Dark Mode toggle persist across reload with translated UI & error', async ({
    page,
  }) => {
    await mockDefaultBackend(page)
    await page.route('**/api/ai/chat/stream', async (route) => {
      await route.fulfill({
        status: 401,
        contentType: 'application/json',
        body: JSON.stringify({ error: { message: 'Invalid API key' } }),
      })
    })

    await page.goto('/')

    // Switch to ES and Dark Mode
    await page.getByRole('button', { name: 'ES', exact: true }).click()
    await page.getByRole('button', { name: 'Cambiar tema' }).click()
    await expect(page.locator('html')).toHaveClass(/\bdark\b/)

    // Reload page -> verify ES and Dark Mode persisted
    await page.reload()
    await expect(page.locator('html')).toHaveClass(/\bdark\b/)
    await expect(page.getByRole('button', { name: 'ES', exact: true })).toHaveAttribute(
      'aria-pressed',
      'true'
    )

    // Verify translated Spanish UI labels
    await expect(page.getByRole('button', { name: 'Limpiar', exact: true })).toBeVisible()
    await expect(page.getByTestId('analyze-stop-button')).toHaveText(/Analizar/)
    await expect(page.getByRole('button', { name: 'Configuración', exact: true })).toBeVisible()

    // Configure OpenRouter in Spanish settings and verify translated Spanish 401 error
    await page.getByRole('button', { name: 'Configuración', exact: true }).click()
    const drawer = page.getByRole('dialog', { name: 'Configuración avanzada' })
    await expect(drawer).toBeVisible()
    await drawer.locator('#ai-provider-select').selectOption('openrouter')
    await drawer.locator('#ai-api-key').fill(OPENROUTER_INVALID_KEY)
    await drawer.locator('#ai-manual-model').fill('openai/gpt-4o-mini')
    await drawer.getByRole('button', { name: 'Listo' }).click()
    await expect(drawer).toBeHidden()

    await page.locator('#ai-chat-input').fill('Explica el plan')
    await page.getByRole('button', { name: 'Enviar' }).click()

    const chatSection = page.getByRole('region', { name: 'Entrenador Híbrido (Stockfish + IA)' })
    const alert = chatSection.getByRole('alert')
    await expect(alert).toBeVisible()
    await expect(alert).toContainText(
      'La clave API no es válida o no corresponde a OpenRouter. Revisa tu clave en Configuración.'
    )
  })

  test('8. Coach context payload in Hybrid vs AI mode and dynamic model filter excludes toolcall model', async ({
    page,
  }) => {
    await mockDefaultBackend(page)

    await page.route('**/api/ai/models', async (route) => {
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          models: [
            { id: 'scaledown/toolcall:free', label: 'Scaledown Toolcall (Free)' },
            { id: 'openai/gpt-4o-mini', label: 'GPT-4o Mini' },
            { id: 'anthropic/claude-3.5-sonnet', label: 'Claude 3.5 Sonnet' },
          ],
        }),
      })
    })

    const capturedPayloads = []
    await page.route('**/api/ai/chat/stream', async (route) => {
      capturedPayloads.push(route.request().postDataJSON())
      const sseBody = [
        'data: {"delta":"Control the center with e4 and develop knights."}',
        '',
        'data: [DONE]',
        '',
      ].join('\n')
      await route.fulfill({
        status: 200,
        headers: {
          'Content-Type': 'text/event-stream; charset=utf-8',
          'Cache-Control': 'no-cache',
        },
        body: sseBody,
      })
    })

    await page.goto('/')

    // Verify dynamic model discovery excludes scaledown/toolcall:free
    await page.getByRole('button', { name: 'Settings', exact: true }).click()
    const drawer = page.getByRole('dialog', { name: 'Advanced Settings' })
    await drawer.locator('#ai-provider-select').selectOption('openrouter')
    await drawer.locator('#ai-api-key').fill(DUMMY_KEY)
    await drawer.getByRole('button', { name: 'Fetch Models' }).click()

    const modelSelect = drawer.locator('#ai-model-select')
    await expect(modelSelect).toBeEnabled()
    const optionValues = await modelSelect.locator('option').evaluateAll((opts) =>
      opts.map((o) => o.value)
    )
    expect(optionValues).not.toContain('scaledown/toolcall:free')
    expect(optionValues).toContain('openai/gpt-4o-mini')
    await drawer.getByRole('button', { name: 'Done' }).click()
    await expect(drawer).toBeHidden()

    // Hybrid mode: run Stockfish analysis then send prompt
    await page.getByRole('tab', { name: 'Hybrid' }).click()
    await page.getByTestId('analyze-stop-button').click()
    await expect(page.getByTestId('best-move-banner')).toBeVisible()

    const prompt = 'Explain the key plan in this position'
    await page.locator('#ai-chat-input').fill(prompt)
    await page.getByRole('button', { name: 'Send' }).click()

    const hybridChat = page.getByRole('region', { name: 'Hybrid Coach (Stockfish + AI)' })
    await expect(hybridChat).toContainText('Control the center with e4 and develop knights.')

    expect(capturedPayloads).toHaveLength(1)
    const hybridPayload = capturedPayloads[0]
    expect(hybridPayload.fen).toBe(START_FEN)
    expect(hybridPayload.mode).toBe('hybrid')
    const hybridUserMsg = hybridPayload.messages[hybridPayload.messages.length - 1].content
    expect(hybridUserMsg).toContain(prompt)
    expect(hybridUserMsg).toContain(
      `[Board FEN: ${START_FEN} | Turn: White | Mode: hybrid | Lang: en]`
    )
    expect(hybridPayload.stockfish_context).toBeTruthy()
    expect(hybridPayload.stockfish_context.bestMoveSan).toBe('e4')

    // Switch to AI mode and send the same prompt
    await page.getByRole('tab', { name: 'AI', exact: true }).click()
    await page.locator('#ai-chat-input').fill(prompt)
    await page.getByRole('button', { name: 'Send' }).click()

    await expect.poll(() => capturedPayloads.length).toBe(2)
    const aiPayload = capturedPayloads[1]
    expect(aiPayload.fen).toBe(START_FEN)
    expect(aiPayload.mode).toBe('ai')
    const aiUserMsg = aiPayload.messages[aiPayload.messages.length - 1].content
    expect(aiUserMsg).toContain(prompt)
    expect(aiUserMsg).toContain(
      `[Board FEN: ${START_FEN} | Turn: White | Mode: ai | Lang: en]`
    )
    expect(aiPayload.stockfish_context).toBeNull()
  })

  test('9. Game-over draw rules (Stalemate and Insufficient material) stop Stockfish, translate in ES, and block board moves', async ({
    page,
  }) => {
    let stopCalls = 0
    await mockDefaultBackend(page)
    await page.route('**/api/stop', async (route) => {
      stopCalls += 1
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({ ok: true }),
      })
    })

    await page.goto('/')

    // Import stalemate FEN
    await page.getByRole('button', { name: 'Import FEN / PGN' }).click()
    const importModal = page.getByRole('dialog', { name: 'Import FEN or PGN' })
    await importModal.locator('#fen-input').fill(STALEMATE_FEN)
    await importModal.getByRole('button', { name: 'Load Position' }).click()
    await expect(importModal).toBeHidden()

    const banner = page.getByTestId('game-over-banner')
    await expect(banner).toBeVisible()
    await expect(banner).toHaveText('Draw — Stalemate')
    await expect.poll(() => stopCalls).toBeGreaterThanOrEqual(1)
    await expect(page.getByTestId('best-move-banner')).toHaveCount(0)
    await expect(page.getByTestId('best-move-arrow')).toHaveCount(0)
    await expect(page.locator('[data-square="h8"]')).toBeDisabled()
    await expect(page.locator('[data-square="f7"]')).toBeDisabled()

    // Verify Spanish translation for Stalemate
    await page.getByRole('button', { name: 'ES', exact: true }).click()
    await expect(banner).toHaveText('Tablas — Rey ahogado')

    // Switch back to EN and import K vs K (Insufficient material)
    await page.getByRole('button', { name: 'EN', exact: true }).click()
    await page.getByRole('button', { name: 'Import FEN / PGN' }).click()
    await importModal.locator('#fen-input').fill(INSUFFICIENT_K_VS_K_FEN)
    await importModal.getByRole('button', { name: 'Load Position' }).click()
    await expect(importModal).toBeHidden()

    await expect(banner).toBeVisible()
    await expect(banner).toHaveText('Draw — Insufficient material')
    await expect(page.locator('[data-square="e2"]')).toBeDisabled()
    await expect(page.locator('[data-square="e5"]')).toBeDisabled()
    await expect(page.getByTestId('best-move-banner')).toHaveCount(0)

    // Verify Spanish translation for Insufficient material
    await page.getByRole('button', { name: 'ES', exact: true }).click()
    await expect(banner).toHaveText('Tablas — Material insuficiente')
  })

  test('10. Manual FEN validation, Black mate-in-1 (-M1 Black), illegal move guard, and responsive viewports', async ({
    page,
  }) => {
    await mockDefaultBackend(page)
    await page.route('**/api/ai/chat/stream', async (route) => {
      const sseBody = [
        'data: {"delta":"Solid development starts with Nf3, or try the illegal Qh8."}',
        '',
        'data: [DONE]',
        '',
      ].join('\n')
      await route.fulfill({
        status: 200,
        headers: {
          'Content-Type': 'text/event-stream; charset=utf-8',
          'Cache-Control': 'no-cache',
        },
        body: sseBody,
      })
    })

    await page.goto('/')

    // Black mate-in-1 FEN displays -M1 Black
    const fenInput = page.locator('#workspace-fen-input')
    await fenInput.fill(BLACK_MATE_IN_1_FEN)
    await page.getByRole('button', { name: 'Apply' }).click()
    const scoreBadge = page.getByTestId('score-badge')
    await expect(scoreBadge).toContainText('-M1')
    await expect(scoreBadge).toContainText('Black')
    await expect(scoreBadge).not.toContainText('White')

    // Import modal rejects corrupt & opposite-check FENs and normalizes incomplete FEN
    await page.getByRole('button', { name: 'Import FEN / PGN' }).click()
    const modal = page.getByRole('dialog', { name: 'Import FEN or PGN' })
    const textarea = modal.locator('#fen-input')

    await textarea.fill('not-a-valid/fen/at/all')
    await modal.getByRole('button', { name: 'Load Position' }).click()
    await expect(modal.getByRole('alert')).toBeVisible()

    await textarea.fill(OPPOSITE_CHECK_FEN)
    await modal.getByRole('button', { name: 'Load Position' }).click()
    await expect(modal.getByRole('alert')).toContainText(/already in check/i)

    await textarea.fill(INCOMPLETE_E4_FEN)
    await expect(modal.getByRole('status')).toContainText(/Incomplete FEN/i)
    await modal.getByRole('button', { name: 'Load Position' }).click()
    await expect(modal).toBeHidden()
    await expect(fenInput).toHaveValue(NORMALIZED_INCOMPLETE_E4_FEN)

    // Illegal move guard in chat
    await configureProvider(page, { provider: 'openai', apiKey: DUMMY_KEY, model: 'gpt-4o-mini' })
    await page.locator('#ai-chat-input').fill('What should White play?')
    await page.getByRole('button', { name: 'Send' }).click()
    const chatSection = page.getByRole('region', { name: 'Hybrid Coach (Stockfish + AI)' })
    await expect(chatSection.getByText('Legal:')).toBeVisible()
    await expect(chatSection.getByRole('alert')).toContainText('Illegal move suggested by AI:')
    await expect(chatSection.getByRole('alert')).toContainText('Qh8')

    // Responsive check on mobile viewport (no horizontal overflow)
    await page.setViewportSize({ width: 390, height: 844 })
    const metrics = await page.evaluate(() => ({
      scrollWidth: document.documentElement.scrollWidth,
      clientWidth: document.documentElement.clientWidth,
    }))
    expect(metrics.scrollWidth).toBeLessThanOrEqual(metrics.clientWidth + 2)
  })
})
