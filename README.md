# ChessAI — Local Stockfish Analysis & Multi-Provider AI Coach

> 🌐 **English** | [Leer en Español](README.es.md)

[![ChessAI CI](https://github.com/L50E02O/chessAI/actions/workflows/ci.yml/badge.svg)](https://github.com/L50E02O/chessAI/actions/workflows/ci.yml)

**ChessAI** is a full-stack chess analysis and coaching application built with a **pure-Rust backend (Axum + Tokio + shakmaty + Stockfish UCI)** and a **React 18 + Vite + Tailwind CSS frontend** managed exclusively with **Bun**. It combines deterministic local Stockfish Multi-PV evaluation, full Light/Dark themes, English/Spanish i18n, strict game-over/draw rules, and decoupled Bring-Your-Own-Key (BYOK) AI coaching with dynamic model discovery, SSE streaming, and legal move verification.

> **Fair Play Notice:** ChessAI is designed strictly as an analysis and study tool for offline positions, PGNs of finished games, and static captures. Automated live game reading on online chess platforms is out of scope and against fair play policies.

---

## Features

- **Interactive Accessible Chessboard:** Click-to-move with legal move highlights, smooth piece re-selection, pawn promotion picker (Q/R/B/N), independent orientation selector (`Auto` / `White bottom` / `Black bottom`), and full ARIA/keyboard support (`role="grid"`, 64 labeled square buttons).
- **FEN & PGN Import with Strict Sanitization & Draw Rules:** Normalizes incomplete FENs with warnings, strictly rejects corrupt or illegal positions (`OPPOSITE_CHECK`, missing/duplicate kings), and enforces terminal game-over rules (**Checkmate**, **Stalemate / Rey ahogado**, **Insufficient material** including same-color bishops, **Threefold repetition**, and **50-move rule**) by locking board moves, stopping Stockfish, and rendering translated draw banners.
- **Local Stockfish Analysis (Multi-PV) + Unified Controls:** Persistent UCI engine process managed safely in Rust with `tokio::sync::Mutex`, `POST /api/stop` cancellation, depth control (`8..22`), persisted `Auto-analyze` toggle, unified stateful `Analyze` / `Stop` button, and persisted **Best Move Guidance** (`Both sides`, `White only`, `Black only`, `Off`).
- **Light & Dark Mode + i18n (`EN` / `ES`):** Persisted Light (`#F8FAFC` / `#EDF2F7`) and Dark (`#0F172A` / `#1E293B`) themes with `prefers-color-scheme` fallback, plus full English/Spanish UI and AI coach language switching.
- **Three Analysis Modes:**
  - **Stockfish:** 100% offline/local analysis with no API keys required.
  - **AI:** Contextual coaching chat grounded in the live FEN, turn, SAN history, and game status (strictly excluding Stockfish data and stopping/hiding engine overlays).
  - **Hybrid:** Combines Stockfish Multi-PV objective evaluation with concise LLM explanations (3–5 bullets).
- **Decoupled Multi-Provider AI (7 Providers) & Clean Error Hygiene:** OpenAI, OpenAI-Compatible (Custom Base URL), Groq, OpenRouter, Ollama (Local), Anthropic (Claude), and Google Gemini — unified via a stateless Rust proxy (`/api/ai/models`, `/api/ai/chat/stream`). Centralized `parseProviderError` maps `401`, `400` (`toolcall`), `402`, `429`, `404`, and `5xx` to short translated messages without leaking raw JSON, env vars, `user_id`, or empty assistant bubbles.
- **Dynamic Model Discovery & Compatibility Filtering:** Queries each provider's live models endpoint, filters out non-chat and tool-calling-only models (such as `scaledown/toolcall:free`), caches results per session, and provides a manual model ID fallback.
- **Streaming & Concurrency Safety:** Incremental SSE streaming with Stop/Cancel support, synchronous analysis invalidation on position change, and dual `requestId` + `FEN` guards preventing stale or out-of-order responses.
- **Illegal Move Guard:** Deterministically validates SAN/UCI moves suggested by the AI against `chess.js` legal moves and alerts the user if an illegal move is proposed.

---

## Tech Stack

| Layer | Technologies |
|---|---|
| **Backend (Rust)** | Rust (`edition 2021`), Axum 0.8, Tokio, `shakmaty 0.27`, `reqwest 0.12`, `image 0.25`, `tower-http`, Stockfish UCI |
| **Frontend** | React 18, Vite 5, Tailwind CSS 3, `chess.js 1.4`, **Bun 1.3.5** (locked package manager) |
| **QA & Automation** | Rust `cargo test`, Vitest + Testing Library + v8 coverage, Playwright E2E, Playwright MCP, ESLint |
| **CI/CD** | GitHub Actions (`.github/workflows/ci.yml`) |

---

## Architecture

```mermaid
flowchart LR
    subgraph Frontend["Frontend — ChessAI (React 18 + Bun :5173)"]
        UI["AppShell + ChessBoard + EvalBar + ContextualChat + SettingsDrawer"]
        Hooks["useChessGame · useStockfishAnalysis · useAiChat · useProviderConfig"]
        Guards["moveValidator.js · byokStorage.js · aiClient.js"]
        UI --> Hooks --> Guards
    end

    subgraph Backend["Backend — Pure Rust (Axum + Tokio :8000)"]
        Router["Axum Router (Strict CORS + Body Limits)"]
        Fen["fen_sanitizer.rs (shakmaty + OPPOSITE_CHECK)"]
        SF["stockfish.rs (Persistent UCI + Mutex + Timeout)"]
        CV["cv/detector.rs (Pure-Rust NCC Template Matching)"]
        AI["ai/providers.rs (7 Providers · Stateless Proxy · Secret Redaction)"]
        Router --> Fen
        Router --> SF
        Router --> CV
        Router --> AI
    end

    Guards -- "REST + SSE + AbortSignal" --> Router
```

---

## Installation & Setup

### Prerequisites
- **Rust** (`rustup` / `cargo` 1.80+)
- **Bun** (`1.3.5` — required and enforced by `scripts/enforce-bun.mjs`; `npm`, `yarn`, and `pnpm` are blocked)
- **Stockfish** binary (available in `PATH`, via `STOCKFISH_PATH`, or at `chessAI/backend/bin/stockfish.exe`)

### 1. Backend (Rust)
```bash
cd chessAI/backend
cp .env.example .env
cargo run
```
On Windows with GNU toolchain:
```powershell
cd chessAI\backend
cargo +stable-x86_64-pc-windows-gnu run
```
Backend runs at `http://localhost:8000` (`GET /health` verifies status).

### 2. Frontend (Bun — Locked)
```bash
cd chessAI/frontend
bun install --frozen-lockfile
bun run dev
```
Frontend runs at `http://localhost:5173`.

> Attempting to run `npm install`, `yarn`, or `pnpm install` will abort with an error instructing to use `bun install`.

---

## Configuration & Security (BYOK)

### Backend Environment Variables (`chessAI/backend/.env.example`)
- `PORT=8000`
- `STOCKFISH_PATH=` (optional override; auto-detects `bin/stockfish.exe` or `PATH`)
- `STOCKFISH_DEPTH=15` (clamped `1..=24`)
- `STOCKFISH_TIMEOUT_SECS=20`
- `ALLOWED_ORIGINS=http://localhost:5173,http://127.0.0.1:5173`
- `MAX_UPLOAD_SIZE=5242880`
- `PIECES_DIR=assets/pieces`

### BYOK Security Model
- **Memory by default:** API keys live only in React session memory and are cleared on page reload.
- **Opt-in persistence:** Saving a key to `localStorage` (`chessai:byok:v1`) requires explicitly checking the consent box with a visible security warning, and can be cleared at any time.
- **Zero key logging & error redaction:** Neither frontend nor backend logs API keys; `sanitizeErrorMessage` / `sanitize_error` redacts tokens (`sk-...`, `gsk_...`, `AIza...`, `sk-ant-...`, exact key values) with `[REDACTED]` before displaying errors.
- **CORS architecture:** Because OpenAI, Anthropic, Groq, and local Ollama enforce browser CORS restrictions, requests are routed through ChessAI's stateless Rust proxy (`/api/ai/models`, `/api/ai/chat/stream`), which validates `http://`/`https://` URLs and never persists keys.

---

## Dynamic Model Discovery & Hybrid Mode

1. Open **Settings** in the top bar.
2. Select one of the 7 providers (`OpenAI`, `OpenAI-Compatible`, `Groq`, `OpenRouter`, `Ollama`, `Anthropic`, `Google Gemini`).
3. Enter your API key (or Base URL for Ollama / Custom) and click **Fetch Models**.
4. ChessAI queries the provider's live models endpoint, filters out non-chat models, caches the session list, and lets you select a model or enter a **Manual Model ID**.
5. Switch to **Hybrid** mode: ChessAI passes the current FEN, side to move, Stockfish evaluation, best move, and Multi-PV lines as structured context to the AI coach, then validates every move mentioned by the AI against `chess.js`.

---

## Known Limitations

- **Live external AI provider tests:** Real paid API calls to OpenAI/Anthropic/Groq/OpenRouter/Gemini are not executed in automated CI without personal API keys; provider contracts, headers, model filtering, SSE parsing, and error redaction are verified deterministically via mocked HTTP/SSE contracts.
- **CV board detection:** Classical template matching uses the 12 chess.com *neo* 2D piece templates; skewed photos, 3D sets, or unsupported board themes may return low confidence and fall back cleanly to manual FEN/PGN import.
- **`UploadImage.jsx` unit coverage:** Currently covered primarily via integration/manual verification (`3.07%` Vitest unit coverage) and tracked as a follow-up in `docs/AI_TEST_AUDIT.md`.

---

## Running Tests

### Backend (Rust — Unit, Golden Dataset & Router Integration)
```bash
cd chessAI/backend
cargo test -- --nocapture
```

### Frontend (Bun — Lint, Unit, Golden Dataset, Concurrency, Coverage & E2E)
```bash
cd chessAI/frontend
bun run lint
bun run test:coverage
bun run build
bun run test:e2e
```

---

## CI/CD

GitHub Actions (`.github/workflows/ci.yml`) runs two jobs on push and pull requests without requiring personal API keys:
1. **`backend-rust`:** installs `stockfish`, runs `cargo fmt --check`, `cargo clippy --all-targets -- -D warnings`, and `cargo test`.
2. **`frontend-bun`:** sets up Bun `1.3.5`, runs `bun install --frozen-lockfile`, `bun run lint`, `bun run test:coverage`, `bun run build`, installs Playwright Chromium, runs `bun run test:e2e`, and uploads the Playwright HTML Report and Vitest coverage artifacts.

---

## Before & After Visual Comparison (Playwright MCP Audits)

| View | Screenshot |
|---|---|
| **Before (Baseline Desktop)** | `docs/screenshots/before/01-desktop-initial.png` |
| **Before (Baseline Mobile)** | `docs/screenshots/before/07-mobile-view.png` |
| **After — Light Mode (EN)** | `docs/screenshots/after/07-light-en.png` |
| **After — Dark Mode (ES)** | `docs/screenshots/after/08-dark-es.png` |
| **After — Stalemate Draw Banner (ES)** | `docs/screenshots/after/09-stalemate-es.png` |
| **After — Mobile Dark Mode (ES)** | `docs/screenshots/after/10-mobile-dark-es.png` |

Playwright MCP (`@playwright/mcp`) was used in both **Phase 1 (Baseline Audit)** and **Phase 6 (Post-Integration Verification)** against live running backend and frontend servers to inspect accessibility trees, browser console logs, network requests, illegal FEN rejection, Black mate labeling, BYOK settings drawer, and responsive viewports.

---

## QA & Architecture Documentation

- [Technical Discovery (Phase 0)](docs/TECHNICAL_DISCOVERY.md)
- [Playwright MCP Audit Baseline (Phase 1)](docs/AUDIT_BASELINE.md)
- [Functional & Technical Specification (Phase 2)](docs/SPEC.md)
- [Test Plan & Golden Dataset Strategy (Phase 2)](docs/TEST_PLAN.md)
- [AI Test Audit (Phase 4)](docs/AI_TEST_AUDIT.md)
- [Golden Dataset Fixture](tests/fixtures/golden_positions.json)

---

## License

MIT (see [LICENSE](LICENSE)).
