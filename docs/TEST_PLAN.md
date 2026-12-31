# Test Plan & QA Strategy — chessAI

> 🌐 **English** | [Leer en Español](es/TEST_PLAN.md)

> **Status:** Draft for approval (End of Phase 2 — SDD)  
> **Reference:** [`docs/SPEC.md`](SPEC.md)

---

## 1. Quality Objectives

- Ensure stability across Stockfish analysis, FEN sanitization, and the new AI / Hybrid / Streaming / BYOK workflows.
- Prevent regressions of all issues recorded in [`docs/AUDIT_BASELINE.md`](AUDIT_BASELINE.md) (`AUD-01` through `AUD-16`).
- Run the entire test pyramid **deterministically and without personal API keys** both locally and in CI/CD.

---

## 2. Test Pyramid & Scope

### 2.1 Unit Tests
- **Rust Backend (`cargo test`):**
  - `fen_sanitizer.rs`: validation and sanitization with `shakmaty` including `OPPOSITE_CHECK`, pawns on ranks 1/8, castling, en passant, incomplete FENs, and garbage input.
  - `stockfish.rs`: full FEN preservation, score formatting (cp/mate for White and Black), depth bounds (`1..=24`).
  - `ai/providers.rs`: request building, authentication headers, model response parsing (chat vs. non-chat filtering), SSE/NDJSON chunk parsing, and HTTP error normalization/redaction (`401`, `403`, `429`, `404`, `500`, timeout) across all 7 provider types.
- **Bun Frontend (`bun run test` with Vitest):**
  - `src/lib/chess.js`: `parseImport`, `setFenTurn`, `formatScore` (incl. negative mate = Black), `evalToWhitePercent`.
  - `src/lib/moveValidator.js`: extraction and validation of SAN/UCI moves proposed by the AI against a given FEN (legal vs. illegal vs. ambiguous).
  - `src/lib/byokStorage.js`: in-memory default storage, explicit-consent persistence, key clearing, and secret redaction in error messages.
  - `src/components/ChessBoard.jsx`: click-to-move, selection change, promotion, orientation, ARIA roles, and arrow geometry (knight vs. diagonal).

### 2.2 Integration Tests
- **Backend (`FastAPI TestClient`):**
  - HTTP contracts and real status codes (`400`/`422` on invalid/illegal FEN, `503` if Stockfish is missing, `200` on valid analysis).
  - AI proxy endpoints (`/api/ai/models`, `/api/ai/chat/stream`) with mocked HTTP transport (`respx` / `unittest.mock` on `httpx.AsyncClient`), verifying that API keys are neither persisted nor logged.
  - Real local Stockfish integration (when the binary is available) and `mock_uci_engine.py` in CI.
- **Frontend (`Vitest` + `Testing Library`):**
  - Full `AdvancedSettingsDrawer` flow (provider selection, Fetch Models, session cache, manual fallback).
  - Hybrid mode flow (verifying Stockfish data is sent to the chat endpoint).
  - Incremental SSE chunk streaming and Cancel/Stop button.

### 2.3 Concurrency & Consistency Tests
- **Frontend (`Vitest`):**
  - **Out-of-order responses:** Fire request #1 (slow promise) followed by request #2 (fast promise); resolve #2 then #1 -> verify UI retains #2 and discards #1.
  - **Rapid FEN changes:** 5 consecutive position changes -> verify the previous 4 `AbortSignal` instances are aborted and `isLoading` stays `true` until #5 resolves.
  - **Stream cancellation:** Abort stream mid-chunks -> verify `Cancelled` state and no subsequent mutations.
- **Backend (`pytest`):**
  - Concurrent requests to `/api/best_move` verifying lock-safe execution without state corruption or engine crashes.

### 2.4 Deterministic E2E Tests (`Playwright Test`)
- **Location:** `chess-vision-fast/frontend/e2e/` (configured via `playwright.config.ts`/`js`).
- **SDET Principles:**
  - Accessible selectors (`getByRole`, `getByLabel`, stable `getByTestId` only when no semantic role exists).
  - **Zero `waitForTimeout`**: waits driven by visible state and intercepted responses.
  - **AI contract interception (`page.route`)**: testing model discovery, SSE streaming, Hybrid mode, illegal AI move detection, and error handling (`401`, `429`, network outage) without consuming real API keys.
  - **Critical flows:**
    1. Initial load + real Stockfish analysis (or controlled CI mock) + arrow and Multi-PV line verification.
    2. Interactive board (moving pieces, toggling turn and moving, navigating move history).
    3. FEN input (valid, normalized incomplete, corrupted, rejected illegal `STATUS_OPPOSITE_CHECK`).
    4. `Stockfish` -> `AI` -> `Hybrid` modes + streaming + cancellation + illegal move guard.
    5. BYOK configuration (in-memory vs. consented `localStorage`) + dynamic model discovery.
    6. Responsive layouts (`1440x900`, `768x1024`, `390x844`) with no overflow or board overlap.

---

## 3. Golden Dataset (`tests/fixtures/golden_positions.json`)

Shared dataset (consumable by both backend `pytest` and frontend `vitest`) with at least **12 representative positions** and verifiable invariants:

| Category | Example / Case | Expected Invariants |
|---|---|---|
| Starting position | `rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1` | Valid, 20 legal moves, evaluation near equality (`-100..+150 cp`). |
| Mate in 1 (White) | `6k1/5ppp/8/8/8/8/5PPP/3R2K1 w - - 0 1` | Valid, best move `Rd8#` (`d1d8`), `mate == +1`, label `White`. |
| Mate in 1 (Black) | `3r2k1/5ppp/8/8/8/8/5PPP/6K1 b - - 0 1` | Valid, best move `Rd1#` (`d8d1`), `mate == -1`, label `Black`. |
| Stalemate | `7k/5Q2/6K1/8/8/8/8/8 b - - 0 1` | Valid, 0 legal moves, `stalemate` state, no engine crash. |
| Castling available | `r3k2r/8/8/8/8/8/8/R3K2R w KQkq - 0 1` | Valid, `KQkq` rights preserved intact after sanitization and analysis. |
| Promotion | `8/4P1k1/8/8/8/8/8/4K3 w - - 0 1` | Valid, best move is promotion (`e7e8q` / `e8=Q`). |
| En passant | `rnbqkbnr/ppp1p1pp/8/3pPp2/8/8/PPPP1PPP/RNBQKBNR w KQkq f6 0 3` | Valid, `f6` square preserved, `exf6` legal. |
| Position in check | `4k3/8/8/8/8/8/4r3/4K3 w - - 0 1` | Valid, White in check, only legal responses to check allowed. |
| Incomplete FEN | `rnbqkbnr/pppppppp/8/8/4P3/8/PPPP1PPP/RNBQKBNR` | Normalized to 6 fields with warning, valid after sanitization. |
| Corrupted FEN | `not-a-valid-fen` / `8/8/8/8` | Rejected with explicit error and HTTP `400`/`422`. |
| Illegal — Opposite check | `4k3/4Q3/8/8/8/8/8/4K3 w - - 0 1` | Rejected (`STATUS_OPPOSITE_CHECK`), **never** sent to Stockfish. |
| Illegal — Missing king | `8/8/8/8/8/8/8/4K3 w - - 0 1` | Rejected (`NO_BLACK_KING`). |

---

## 5. Risk Mapping — UX, i18n, Dark Mode & Draw Rules Sprint (Requirements 1–9)

| Requirement | Critical Risk | Pyramid Level | Planned Coverage |
|---|---|---|---|
| **1. API errors & model filtering** | Leaking raw JSON, `OPENAI_API_KEY`/`user_id`, or an empty bubble on error; *tool-calling*-only models (`scaledown/toolcall:free`) selectable. | Unit (Vitest + Rust) + E2E (Playwright) | `parseProviderError` table (`401`/`400 toolcall`/`402`/`429`/`404`/`5xx`/network/corrupt JSON in `es`/`en`), `isCompatibleChatModel` filter, E2E `401` error with no empty bubble. |
| **2. Real context + concise prompt** | Stale closure sending old FEN; leaking Stockfish data in `AI` mode; model ignoring `system` prompt. | Unit (`coachContext.test.js`) + E2E | Verifies exact `FEN`, side to move, SAN, status, active language, `[Board FEN: ... \| Turn: ... \| Mode: ... \| Lang: ...]` footer, `Hybrid` vs. `AI` separation. |
| **3. Frozen Best Move / arrow** | Banner or arrow from previous position visible after moving or switching to `AI`; late response overwriting current board. | Unit (`concurrency.test.js`) + E2E | Synchronous invalidation on move/FEN/`Clear`, discard via `requestId` + `FEN`, `stop` signal and cleanup when switching to `AI`. |
| **4. Side-filtered Best Move visibility** | Showing arrow on a disallowed turn or losing preference after reload. | Unit (`shouldShowBestMove`) + E2E | `both`/`white`/`black`/`off` × `w`/`b` matrix + page reload validating `localStorage`. |
| **5. Unified `Analyze`/`Stop` button + `Auto-analyze`** | Redundant dual buttons or engine running in `AI` mode. | Unit + E2E | Persisted `Auto-analyze` toggle, `Analyze` → `Stop` → `Stopped` transition, hidden/disabled in `AI` mode. |
| **6. Removal of `OCR Upload` / `Export PGN`** | Dead code or residual buttons in the action bar. | Lint + E2E | Removal of `UploadImage.jsx` and dead imports; E2E confirms absence of both buttons and presence of `Clear` + orientation. |
| **7. Dark Mode** | Unreadable contrast or losing theme on reload. | Unit (`useTheme`) + E2E + Playwright MCP | `localStorage` persistence, `prefers-color-scheme` fallback, light/dark screenshots. |
| **8. i18n (`EN` / `ES`)** | Mixed-language strings or desynchronized coach language. | Unit (`translations` + `parseProviderError`) + E2E + MCP | Persisted `EN / ES` selector, full UI/error/draw translation, and language in coach payload. |
| **9. Game over & draw rules** | Allowing moves after stalemate/insufficient material or leaving Stockfish running. | Golden Dataset (21 positions) + Rust + Vitest + E2E | `stalemate`, `K vs K`, `K+B vs K`, `K+N vs K`, `K+B vs K+B` same-color (draw) vs. opposite-color (NOT draw), 50-move rule, threefold repetition, board lock, and Stockfish stop. |


1. **Lint + Format:** 0 errors (`eslint` in frontend, `ruff` in backend).
2. **Unit + Golden + Integration:** 100% passing in `pytest` and `vitest`.
3. **Playwright E2E:** 100% passing deterministically with generated HTML report.
4. **Coverage:** Real coverage measured via `pytest-cov` and `@vitest/coverage-v8`, prioritizing critical modules (`fen_sanitizer`, `ai/providers`, `moveValidator`, concurrency hooks).
5. **Test Audit:** Documented in [`docs/AI_TEST_AUDIT.md`](AI_TEST_AUDIT.md) with real defects found and fixed.
6. **CI/CD:** GitHub Actions workflow verified on a live run (or documented if push is not authorized).
