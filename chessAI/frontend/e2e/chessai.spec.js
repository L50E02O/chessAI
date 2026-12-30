import { test, expect } from '@playwright/test'

const START_FEN = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1'
const BLACK_MATE_IN_1_FEN = '3r2k1/5ppp/8/8/8/8/5PPP/6K1 b - - 0 1'
const OPPOSITE_CHECK_FEN = '4k3/4Q3/8/8/8/8/8/4K3 w - - 0 1'
const INCOMPLETE_E4_FEN = 'rnbqkbnr/pppppppp/8/8/4P3/8/PPPP1PPP/RNBQKBNR'
const NORMALIZED_INCOMPLETE_E4_FEN = 'rnbqkbnr/pppppppp/8/8/4P3/8/PPPP1PPP/RNBQKBNR w - - 0 1'
const DUMMY_KEY = 'sk-test-secret-12345'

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

async function configureDummyOpenAiKey(page, { model = 'gpt-4o-mini', persist = false } = {}) {
  await page.getByRole('button', { name: 'Settings', exact: true }).click()
  const dialog = page.getByRole('dialog', { name: 'Advanced Settings' })
  await expect(dialog).toBeVisible()

  await dialog.locator('#ai-provider-select').selectOption('openai')
  await dialog.locator('#ai-api-key').fill(DUMMY_KEY)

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
  test('1. Initial load, engine status badge, and Stockfish Analyze Multi-PV without console errors', async ({
    page,
  }) => {
    const consoleErrors = []
    const pageErrors = []
    page.on('console', (msg) => {
      if (msg.type() === 'error') consoleErrors.push(msg.text())
    })
    page.on('pageerror', (err) => {
      pageErrors.push(err.message)
    })

    await mockDefaultBackend(page)
    await page.goto('/')

    await expect(page.getByRole('heading', { name: 'ChessAI', level: 1 })).toBeVisible()
    await expect(page.getByText('Stockfish 17 NNUE')).toBeVisible()

    await page.getByRole('button', { name: 'Analyze' }).click()

    const bestMoveBanner = page.getByTestId('best-move-banner')
    await expect(bestMoveBanner).toBeVisible()
    await expect(bestMoveBanner).toContainText('Best Move:')
    await expect(bestMoveBanner).toContainText('e4')

    const evalSection = page.getByRole('region', { name: 'Stockfish Evaluation' })
    await expect(evalSection.getByText('1. e4')).toBeVisible()
    await expect(evalSection.getByText('2. d4')).toBeVisible()
    await expect(evalSection.getByText('e4 e5 Nf3 Nc6')).toBeVisible()

    expect(consoleErrors).toEqual([])
    expect(pageErrors).toEqual([])
  })

  test('2. Interactive board move (e2 -> e4) updates move log and Black mate-in-1 displays -M1 Black', async ({
    page,
  }) => {
    await mockDefaultBackend(page)
    await page.goto('/')

    // Play 1. e4 via board squares
    await page.locator('[data-square="e2"]').click()
    await expect(page.locator('[data-square="e4"]')).toHaveAttribute('data-legal-target', 'true')
    await page.locator('[data-square="e4"]').click()

    const moveLog = page.getByRole('region', { name: 'Move Log' })
    await expect(moveLog).toContainText('1/1')
    await expect(moveLog.getByRole('button', { name: 'e4' })).toBeVisible()
    await expect(page.locator('#workspace-fen-input')).toHaveValue(/4P3/)

    // Load Black mate-in-1 FEN and verify -M1 / Black (NOT White)
    const fenInput = page.locator('#workspace-fen-input')
    await fenInput.fill(BLACK_MATE_IN_1_FEN)
    await page.getByRole('button', { name: 'Apply' }).click()

    const scoreBadge = page.getByTestId('score-badge')
    await expect(scoreBadge).toContainText('-M1')
    await expect(scoreBadge).toContainText('Black')
    await expect(scoreBadge).not.toContainText('White')
    await expect(page.getByTestId('eval-text')).toHaveText('-M1')
  })

  test('3. Manual FEN import validation (corrupt, opposite-check, and incomplete normalization)', async ({
    page,
  }) => {
    let bestMoveCalls = 0
    await mockDefaultBackend(page)
    await page.route('**/api/best_move', async (route) => {
      bestMoveCalls += 1
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          uci: 'e2e4',
          san: 'e4',
          score: { cp: 20, mate: null },
          score_text: '+0.20',
          lines: [{ rank: 1, move: 'e4', uci: 'e2e4', score_text: '+0.20', depth: 15 }],
        }),
      })
    })

    await page.goto('/')
    await page.getByRole('button', { name: 'Import FEN / PGN' }).click()

    const modal = page.getByRole('dialog', { name: 'Import FEN or PGN' })
    await expect(modal).toBeVisible()
    const textarea = modal.locator('#fen-input')

    // 3a. Corrupt FEN -> alert shown, no duplicate "Invalid FEN:" prefix
    await textarea.fill('not-a-valid/fen/at/all')
    await modal.getByRole('button', { name: 'Load Position' }).click()
    const alert = modal.getByRole('alert')
    await expect(alert).toBeVisible()
    const corruptErrText = await alert.textContent()
    expect(corruptErrText).not.toMatch(/Invalid FEN:\s*Invalid FEN:/i)
    expect(bestMoveCalls).toBe(0)

    // 3b. Illegal opposite-check FEN -> rejected cleanly before calling Stockfish
    await textarea.fill(OPPOSITE_CHECK_FEN)
    await modal.getByRole('button', { name: 'Load Position' }).click()
    await expect(alert).toBeVisible()
    await expect(alert).toContainText(/already in check/i)
    expect(bestMoveCalls).toBe(0)

    // 3c. Incomplete FEN -> normalization status shown and accepted cleanly
    await textarea.fill(INCOMPLETE_E4_FEN)
    await expect(modal.getByRole('status')).toContainText(/Incomplete FEN/i)
    await modal.getByRole('button', { name: 'Load Position' }).click()

    await expect(modal).toBeHidden()
    await expect(page.locator('#workspace-fen-input')).toHaveValue(NORMALIZED_INCOMPLETE_E4_FEN)
  })

  test('4. BYOK configuration, opt-in localStorage consent, and dynamic model discovery', async ({
    page,
  }) => {
    await mockDefaultBackend(page)
    await page.route('**/api/ai/models', async (route) => {
      const payload = route.request().postDataJSON() || {}
      expect(payload.provider).toBe('openai')
      expect(payload.api_key).toBe(DUMMY_KEY)
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          models: [
            { id: 'gpt-4o-mini', label: 'GPT-4o Mini' },
            { id: 'gpt-4o', label: 'GPT-4o' },
          ],
        }),
      })
    })

    await page.goto('/')
    await page.getByRole('button', { name: 'Settings', exact: true }).click()

    const drawer = page.getByRole('dialog', { name: 'Advanced Settings' })
    await expect(drawer).toBeVisible()

    // Select provider and enter dummy API key
    await drawer.locator('#ai-provider-select').selectOption('openai')
    await drawer.locator('#ai-api-key').fill(DUMMY_KEY)

    // Verify localStorage does NOT store key by default
    const storedBeforeConsent = await page.evaluate(() => localStorage.getItem('chessai:byok:v1'))
    expect(storedBeforeConsent).toBeNull()

    // Check consent checkbox -> verify localStorage stores key
    const consentCheckbox = drawer.getByLabel('Remember API key in this browser (localStorage)')
    await consentCheckbox.check()
    await expect(consentCheckbox).toBeChecked()

    const storedAfterConsent = await page.evaluate(() => localStorage.getItem('chessai:byok:v1'))
    expect(storedAfterConsent).toContain(DUMMY_KEY)

    // Click Fetch Models -> verify dropdown populates dynamically
    const modelSelect = drawer.locator('#ai-model-select')
    await expect(modelSelect).toBeDisabled()
    await drawer.getByRole('button', { name: 'Fetch Models' }).click()

    await expect(modelSelect).toBeEnabled()
    await expect(modelSelect.locator('option')).toHaveCount(2)
    await modelSelect.selectOption('gpt-4o')
    await expect(modelSelect).toHaveValue('gpt-4o')

    // Close drawer and verify selected model reflected in chat header
    await drawer.getByRole('button', { name: 'Done' }).click()
    await expect(drawer).toBeHidden()
    await expect(page.getByText(/OpenAI · gpt-4o/)).toBeVisible()
  })

  test('5. Hybrid mode streaming SSE includes stockfish_context & FEN and triggers illegal move guard', async ({
    page,
  }) => {
    await mockDefaultBackend(page)

    let capturedStreamPayload = null
    await page.route('**/api/ai/chat/stream', async (route) => {
      capturedStreamPayload = route.request().postDataJSON()
      const sseBody = [
        'data: {"delta":"Solid development starts with "}',
        '',
        'data: {"delta":"Nf3 to control the center, "}',
        '',
        'data: {"delta":"or try the illegal Qh8."}',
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
    await configureDummyOpenAiKey(page, { model: 'gpt-4o-mini' })

    // Switch to Hybrid mode and run Stockfish analysis
    const hybridTab = page.getByRole('tab', { name: 'Hybrid' })
    await hybridTab.click()
    await expect(hybridTab).toHaveAttribute('aria-selected', 'true')

    await page.getByRole('button', { name: 'Analyze' }).click()
    await expect(page.getByTestId('best-move-banner')).toBeVisible()

    // Send chat question
    const chatInput = page.locator('#ai-chat-input')
    await expect(chatInput).toBeEnabled()
    await chatInput.fill('What should White play here?')
    await page.getByRole('button', { name: 'Send' }).click()

    // Assert request payload contained stockfish_context and fen
    const chatSection = page.getByRole('region', { name: 'Hybrid Coach (Stockfish + AI)' })
    await expect(chatSection).toContainText(
      'Solid development starts with Nf3 to control the center, or try the illegal Qh8.'
    )

    expect(capturedStreamPayload).not.toBeNull()
    expect(capturedStreamPayload.fen).toBe(START_FEN)
    expect(capturedStreamPayload.stockfish_context).toBeTruthy()
    expect(capturedStreamPayload.stockfish_context.best_move).toBe('e4')

    // Assert legal badge and illegal move warning banner appear
    await expect(chatSection.getByText('Legal:')).toBeVisible()
    await expect(chatSection).toContainText('Nf3')
    const illegalAlert = chatSection.getByRole('alert')
    await expect(illegalAlert).toBeVisible()
    await expect(illegalAlert).toContainText('Illegal move suggested by AI:')
    await expect(illegalAlert).toContainText('Qh8')
  })

  test('6. Error handling redacts API secrets from HTTP 401 responses', async ({ page }) => {
    await mockDefaultBackend(page)
    await page.route('**/api/ai/chat/stream', async (route) => {
      await route.fulfill({
        status: 401,
        contentType: 'application/json',
        body: JSON.stringify({ error: `Invalid key ${DUMMY_KEY}` }),
      })
    })

    await page.goto('/')
    await configureDummyOpenAiKey(page, { model: 'gpt-4o-mini' })

    const chatInput = page.locator('#ai-chat-input')
    await chatInput.fill('Explain this opening')
    await page.getByRole('button', { name: 'Send' }).click()

    const chatSection = page.getByRole('region', { name: 'Hybrid Coach (Stockfish + AI)' })
    const errorAlert = chatSection.getByRole('alert')
    await expect(errorAlert).toBeVisible()
    await expect(errorAlert).toContainText('[REDACTED]')
    await expect(errorAlert).not.toContainText(DUMMY_KEY)

    const bodyText = await page.locator('body').innerText()
    expect(bodyText).not.toContain(DUMMY_KEY)
  })

  test('7. Responsive layout has no horizontal overflow on mobile (390x844) and tablet (768x1024)', async ({
    page,
  }) => {
    await mockDefaultBackend(page)

    const viewports = [
      { width: 390, height: 844 },
      { width: 768, height: 1024 },
    ]

    for (const viewport of viewports) {
      await page.setViewportSize(viewport)
      await page.goto('/')

      await expect(page.getByRole('heading', { name: 'ChessAI', level: 1 })).toBeVisible()
      await expect(page.getByRole('grid', { name: 'Chess board' })).toBeVisible()
      await expect(page.getByRole('button', { name: 'Analyze' })).toBeVisible()
      await expect(page.getByRole('button', { name: 'Settings', exact: true })).toBeVisible()

      const metrics = await page.evaluate(() => ({
        scrollWidth: document.documentElement.scrollWidth,
        clientWidth: document.documentElement.clientWidth,
      }))
      expect(metrics.scrollWidth).toBeLessThanOrEqual(metrics.clientWidth + 2)
    }
  })
})
