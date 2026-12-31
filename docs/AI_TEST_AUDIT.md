# AI Test Audit — ChessAI (QA / SDET Review)

> 🌐 **English** | [Leer en Español](es/AI_TEST_AUDIT.md)

> **Date:** 2026-12-30  
> **Scope:** Real technical audit of pre-existing tests at project start and tests generated/iterated during Phase 3 and Phase 4 (Rust `cargo test`, Frontend `vitest`, and E2E `Playwright`).

---

## 1. Findings & Applied Fixes

| Initial Test | Defect Detected | Fix Applied | Result |
|---|---|---|---|
| `backend/tests/test_fen_sanitizer.py` (initial state) | Included no negative test case for `STATUS_OPPOSITE_CHECK` (non-moving side's king in check). This allowed the illegal position `4k3/4Q3/8/8/8/8/8/4K3 w - - 0 1` to reach Stockfish and crash the engine (`AUD-01`). | Added `illegal_opposite_check` to the Golden Dataset (`tests/fixtures/golden_positions.json`) and verified it in both `backend-rust/tests/integration_tests.rs` (`shakmaty`) and `frontend/src/lib/golden.test.js`. | **PASS** — Deterministic rejection with `OPPOSITE_CHECK` and HTTP `422` without invoking Stockfish. |
| `backend-rust/tests/integration_tests.rs::fen_sanitizer_prunes_impossible_castling_and_repairs_backrank_pawn` | Invalid AI-generated test data: `"4P1k1/8/8/8/8/8/8/4K3 w - - 0 1"` repaired the `e8` pawn into a White Queen on `e8`, giving immediate check to the Black king on `g8` with White to move (`OPPOSITE_CHECK`), causing the assertion to fail. | Replaced with a legal post-repair FEN (`"4P3/6k1/8/8/8/8/8/4K3 w - - 0 1"`, Black king on `g7`) that keeps the strict `OPPOSITE_CHECK` rule intact. | **PASS** — Test passes without weakening the validator. |
| `frontend/src/App.test.jsx` (initial state) | Had only 3 shallow tests with `api.js` completely mocked; did not test turn toggling, negative mate (`-M1 Black`), `AbortController` concurrency, or OCR errors (`AUD-03` to `AUD-06`). | Added `src/hooks/concurrency.test.js` with out-of-order deferred promises and 5 rapid FEN changes, `src/components/ChessBoard.test.jsx` (ARIA, promotion, diagonal vs. knight arrows), and Black mate tests in `golden.test.js` and E2E. | **PASS** — 75/75 unit/component tests and 7/7 deterministic E2E tests. |
| `frontend/e2e/chessai.spec.js` (first run) | Ambiguous selector `getByRole('button', { name: 'Settings' })` collided in strict mode with the `Open Settings` button in `ContextualChat`'s empty state. | Refined to `getByRole('button', { name: 'Settings', exact: true })` to eliminate ambiguity and fragility. | **PASS** — Strict, accessible selector with no false positives. |
| `frontend/vite.config.js` + `package.json` | Vitest attempted to discover and run `e2e/chessai.spec.js` (Playwright suite), and `@vitest/coverage-v8@^5.1.2` was incompatible with `vitest@2.1.9` (`BaseCoverageProvider` error). | Excluded `e2e/**`, `playwright-report/**`, and `test-results/**` in `vite.config.js` and aligned `@vitest/coverage-v8@2.1.9`. | **PASS** — `bun run test:coverage` runs only Vitest and generates real v8 coverage (76.37% lines). |
| `frontend/e2e/chessai.spec.js` (anti-flakiness check) | Typical risk in AI-generated E2E tests: relying on `waitForTimeout` or real external provider credentials. | Prohibited `waitForTimeout` (0 verified occurrences), used visible-state waits (`toBeVisible`, `toContainText`) and intercepted contracts via `page.route` for `/api/ai/models` and SSE `/api/ai/chat/stream`. | **PASS** — Stable E2E tests without personal API keys. |
| `tests/fixtures/golden_positions.json` (draw rules expansion) | 4 initially generated draw FENs (`K+N vs K`, `K+B vs K+B` same/opposite color, 50-move rule) placed a White piece giving check to the Black king with White to move (`OPPOSITE_CHECK`), making them illegal positions. | The strict validator caught all 4 illegal positions; relocated knight (`d3->b3`), bishop (`c3->c1`, preserving square color parity), and rook (`e2->a2`) to obtain 21 100%-valid positions across `shakmaty` and `chess.js`. | **PASS** — 21/21 positions validated in Rust and Vitest. |
| `frontend/src/hooks/useAiChat.js` (`401` error handling) | Initial implementation created an empty assistant bubble before receiving the first SSE chunk; when the provider returned `401`, an empty container remained above the error banner and raw JSON strings leaked. | Delayed assistant bubble creation until the first non-empty delta, centralized `parseProviderError(error, provider, locale)` with table-driven tests (`es`/`en`), and added an E2E assertion verifying `0` empty bubbles and zero leaks of `OPENAI_API_KEY`/`user_id`/raw JSON. | **PASS** — Verified in `providerError.test.js`, `concurrency.test.js`, and E2E scenario 1. |
| `frontend/src/hooks/useStockfishAnalysis.js` (`requestId` + `FEN` concurrency) | Checking only `requestId` was insufficient if the user switched to `AI` mode or a terminal position (`stalemate`) while a response was already in flight. | Added synchronous `clearAnalysis()` invalidation, dual `requestIdRef` + `activeFenRef` guard, and best-effort `POST /api/stop` call to the Rust backend on `Stop` or switching to `AI`. | **PASS** — Verified in `concurrency.test.js` and E2E scenarios 2, 3, and 5. |
| `frontend/src/lib/modelFilter.js` & `backend/src/ai/providers.rs` | Free *tool-calling*-only models such as `scaledown/toolcall:free` passed the basic chat filter and failed with HTTP `400` on standard text messages. | Added explicit `/tool[-_]?call/i` exclusion in both Rust backend (`is_chat_model`) and frontend (`isCompatibleChatModel`), plus dedicated mapping for `400` with `tools`/`toolcall` in `parseProviderError`. | **PASS** — Verified in Rust `cargo test`, `modelFilter.test.js`, and E2E scenario 8. |

---

## 2. Known Coverage Gaps (QA Honesty)

- `src/index.jsx` (`0%`) is the `ReactDOM.createRoot` mount entrypoint.
- Live calls to paid external APIs (OpenAI, Anthropic, Groq, OpenRouter, Gemini) are **not** executed in CI without personal credentials; HTTP/SSE contracts are verified via deterministic mocks in Rust and Playwright (`page.route`).
- `UploadImage.jsx` was completely removed alongside the `OCR Upload` and `Export PGN` buttons, eliminating the main block of dead/uncovered frontend code.
