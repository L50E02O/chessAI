# Functional & Technical Specification — chessAI

> 🌐 **English** | [Leer en Español](es/SPEC.md)

> **Status:** Draft for approval (End of Phase 2 — SDD)  
> **Basis:** Findings from [`docs/TECHNICAL_DISCOVERY.md`](TECHNICAL_DISCOVERY.md) and [`docs/AUDIT_BASELINE.md`](AUDIT_BASELINE.md)

---

## 1. Problem Statement & Scope

`chessAI` (`chess-vision-fast`) currently has a working local Stockfish analysis core and CV screenshot detection, but suffers from:
1. Critical defects in FEN validation (opposite-check positions crash Stockfish), concurrency (`AbortController` race condition), state synchronization (`Turn` toggle, failed OCR), and security (`CORS *` with credentials, HTTP 200 on errors).
2. Complete absence of decoupled AI capabilities (BYOK, dynamic model discovery, streaming, contextual chat, Hybrid Stockfish + LLM mode with legal move validation).
3. Cluttered dark-mode UI with accessibility gaps and mobile layout overlaps.
4. No Playwright E2E tests, no Golden Dataset, and no CI/CD pipeline.

The goal is to evolve `chessAI` while preserving its working features (interactive board, FEN/PGN import, image OCR, local Stockfish) and introducing a clean, modular, verifiable architecture suitable for a QA Automation / SDET portfolio.

---

## 2. Acceptance Criteria Matrix (20 Criteria)

| ID | Description | Priority | Expected Outcome | Verification Method | Required Evidence |
|---|---|---|---|---|---|
| **AC-01** | **Initial load** | Critical | App loads with zero console/network errors, renders the board in the starting position, queries `/api/engine`, and reflects actual Stockfish availability. | Playwright E2E + Playwright MCP | Screenshot + console log (0 errors) + E2E test. |
| **AC-02** | **Interactive board** | Critical | Supports legal moves (click-to-move with legal square highlights, castling, en passant, and promotion picker), board flip, clickable move history navigation, and synchronized turn toggle with `chess.js`. | Vitest + Playwright E2E | Component/E2E tests verifying moves, turn toggle, and navigation. |
| **AC-03** | **Manual FEN / PGN input** | Critical | User can input FEN or PGN from an accessible control; valid FEN/PGN updates board and history; errors display clear feedback without duplicated prefixes, and the modal resets cleanly on reopen. | Vitest + Playwright E2E | `ImportModal` tests + E2E with valid/invalid FEN and PGN. |
| **AC-04** | **FEN sanitization** | Critical | Incomplete FENs (e.g., board placement only) are normalized with visible warnings; corrupted FENs or illegal positions (missing king, multiple kings, pawns on ranks 1/8 without deficit, **opposite check `STATUS_OPPOSITE_CHECK`**, invalid en passant) are rejected with HTTP 400/422 and a readable message without crashing Stockfish. | Pytest (Golden Dataset) + Vitest + E2E | Golden Dataset suite passing 100% + crash-free rejection test. |
| **AC-05** | **Image import (OCR)** | High | Uploading, dragging, or pasting an image honors the `OCR Dir` selector (`auto`/`front`/`back`), displays results or a clean error without stuck loading state or stale evaluation, and does not intercept `Ctrl+V` when a modal or text input is focused. | Pytest + Vitest + Playwright E2E | `UploadImage` test + E2E with mocked and real responses. |
| **AC-06** | **Stockfish initialization** | Critical | Backend discovers Stockfish (`STOCKFISH_PATH`, `app/bin/`, `shutil.which`, common paths), manages the engine safely (lock/concurrency and timeout), and reports the real engine name and availability at `GET /api/engine`. | Pytest (unit + integration) | `stockfish_engine` and `/api/engine` tests (available and missing). |
| **AC-07** | **Position analysis** | Critical | Stockfish analyzes the position preserving actual FEN castling, en passant, and side to move (without corrupting history), enforces bounded depth (`1..24`), and renders accurate scores (`+cp`, `-cp`, `M+n` White, `M-n` Black) with a synchronized `EvalBar`. | Pytest + Vitest + E2E | Unit tests + screenshots of mate for White and Black. |
| **AC-08** | **Best-move suggestions** | High | Displays up to 3 Multi-PV lines with best UCI/SAN move, geometrically accurate arrow (curved only for knights, straight for diagonals/orthogonals), without overlapping the board on mobile or desktop. | Vitest + Playwright E2E + MCP | Arrow geometry test + desktop/mobile screenshots. |
| **AC-09** | **Stockfish mode** | Critical | Works 100% offline/locally with zero API keys or AI providers configured. | Playwright E2E + MCP | Full flow executed without AI credentials. |
| **AC-10** | **AI mode** | High | Enables chatting with the selected AI provider by sending current position context (FEN, side to move, recent move history) without requiring prior Stockfish analysis. | Vitest + Playwright E2E (mocked contract) | Contract payload test + E2E flow in AI mode. |
| **AC-11** | **Hybrid mode** | Critical | Runs/consumes objective Stockfish data (FEN, side to move, evaluation, best moves, PV lines) and injects it into the LLM prompt to explain alternatives and answer user questions. | Vitest + Pytest + Playwright E2E | Test verifying Stockfish context injection into the LLM request. |
| **AC-12** | **BYOK configuration** | Critical | API keys reside only in session memory by default; persisting to `localStorage` requires explicit consent with a security warning; no key ever appears in logs, screenshots, commits, or error messages. | Vitest + Pytest + Playwright E2E | Storage/consent tests + error/log redaction tests. |
| **AC-13** | **Dynamic model discovery** | Critical | User selects a provider, enters an API key (and Base URL if applicable), and clicks "Fetch Models"; the real provider endpoint is queried, chat-capable models are filtered, results are cached per session, and manual Model ID entry is available as fallback. | Vitest + Pytest + Playwright E2E (mocked contracts) | Tests per provider adapter + UI selection/manual fallback. |
| **AC-14** | **Response streaming** | High | AI responses render progressively by chunks (SSE / `ReadableStream`) with an active streaming indicator and a stop button. | Vitest + Playwright E2E (mocked SSE) | Incremental chunk and progressive rendering test. |
| **AC-15** | **Contextual chat** | High | Maintains conversation history scoped to the game/position, supports follow-up questions, clears/resets context on major position changes or user request, and displays the reference position. | Vitest + Playwright E2E | Multi-turn contextual chat flow tests. |
| **AC-16** | **AI-proposed move validation** | Critical | A deterministic validator (`chess.js`) checks moves (SAN/UCI) recommended by the AI against the current FEN: distinguishes legal from illegal moves and visually alerts the user if the AI suggests an illegal move, preventing it from being presented as a valid recommendation. | Vitest (unit) + Playwright E2E | Tests with AI responses containing legal and illegal moves. |
| **AC-17** | **Request cancellation** | Critical | Both Stockfish analysis and AI streaming can be cancelled explicitly (Stop/Cancel button) or implicitly on position/depth changes via `AbortController`, releasing loading state immediately. | Vitest + Playwright E2E | In-flight cancellation tests (Stockfish and streaming). |
| **AC-18** | **Stale response prevention** | Critical | Using a monotonic `requestId` verified before applying state, out-of-order responses or responses from previous positions **never** overwrite the current position's analysis or chat. | Vitest (concurrency tests) + Playwright E2E | Deterministic tests with out-of-order deferred promises. |
| **AC-19** | **Error handling** | High | Clear, actionable states for: unavailable engine, invalid position, missing/invalid API key (401/403), rate limit (429), timeout/network failure, unavailable model — without exposing stack traces or secrets. | Pytest + Vitest + Playwright E2E | Error normalization tests + error state screenshots. |
| **AC-20** | **Responsive & accessibility** | High | Board-centric UI (light palette `#F8FAFC` / `#EDF2F7` + accent), operable across desktop (`1440px`), tablet (`768px`), and mobile (`390px`) with no overlaps; squares and modals feature ARIA roles, focus handling, and keyboard support (`Escape`, `Enter`). | Playwright E2E + Playwright MCP | Desktop/tablet/mobile screenshots + ARIA/keyboard verification. |

---

## 3. Target Architecture

```mermaid
flowchart TB
    subgraph UI["Frontend (React 18 + Vite + Tailwind)"]
        Layout["AppShell (Header + ModeSelector + Main Workspace)"]
        BoardPanel["BoardWorkspace (EvalBar + ChessBoard + FEN Bar + MoveLog)"]
        AnalysisPanel["AnalysisPanel (Stockfish Lines + Mode View)"]
        ChatPanel["ContextualChat (Streaming + Illegal Move Guard)"]
        SettingsDrawer["AdvancedSettingsDrawer (BYOK + Provider + Dynamic Models + Stockfish Depth)"]
        Hooks["State & Concurrency Controllers (useChessGame, useStockfishAnalysis, useAiChat, useProviderConfig)"]
        MoveGuard["moveValidator.js (chess.js legal move checker)"]
        AdaptersFE["aiClient.js (Unified Provider Contract + Session Model Cache)"]

        Layout --> BoardPanel
        Layout --> AnalysisPanel
        Layout --> ChatPanel
        Layout --> SettingsDrawer
        BoardPanel --> Hooks
        AnalysisPanel --> Hooks
        ChatPanel --> Hooks
        ChatPanel --> MoveGuard
        SettingsDrawer --> Hooks
        Hooks --> AdaptersFE
    end

    subgraph BE["Backend (Rust — Axum + Tokio :8000)"]
        Main["src/main.rs (Router + Strict CORS + Error Handlers)"]
        ChessRoutes["src/routes/chess.rs (/api/engine, /api/best_move, /api/detect*, /api/validate_fen, /api/context)"]
        AiProxyRoutes["src/routes/ai.rs (/api/ai/models, /api/ai/chat/stream — Stateless Proxy, No Key Storage/Logs)"]
        Sanitizer["src/chess/fen_sanitizer.rs (shakmaty + STATUS_OPPOSITE_CHECK)"]
        EnginePool["src/chess/stockfish.rs (Persistent UCI Process + Tokio Mutex + Timeout)"]
        ProviderRegistry["src/ai/providers.rs (OpenAI, Groq, OpenRouter, Ollama, Anthropic, Gemini, Custom)"]
        CV["src/cv/detector.rs (Pure Rust image crate + Template Matching NCC)"]

        Main --> ChessRoutes
        Main --> AiProxyRoutes
        ChessRoutes --> Sanitizer
        ChessRoutes --> EnginePool
        ChessRoutes --> CV
        AiProxyRoutes --> ProviderRegistry
    end

    Hooks -- "REST + AbortSignal" --> ChessRoutes
    AdaptersFE -- "REST + SSE Stream + AbortSignal" --> AiProxyRoutes
```

### Key Architectural Decisions
1. **Separation of concerns:** Extract all business logic out of `App.jsx` into dedicated hooks and pure services (`src/hooks/`, `src/services/`, `src/lib/`).
2. **Stateless Backend AI Proxy (CORS-safe):**
   - **Real CORS constraint:** In browsers, **OpenAI**, **Anthropic** (requires the `anthropic-dangerous-direct-browser-access: true` header and remains blocked in many environments), **Groq**, and remote **Custom/Ollama** endpoints enforce strict CORS policies.
   - **Solution:** Leveraging the existing backend, expose two stateless endpoints (`/api/ai/models` and `/api/ai/chat/stream`) with independent provider adapters (`app/ai/providers/`). The API key travels over HTTPS/localhost headers/body solely for the duration of the request, is **never persisted to disk/global RAM or written to logs**, and any upstream error is sanitized before returning to the client.
   - **Transparency:** If someone deploys only the frontend without the backend, the adapters document the CORS limitation; with the local/Docker backend, all providers work seamlessly without CORS errors.
3. **Stable & safe Stockfish engine:**
   - Remove mutation of `move_history_uci` with suggested moves and removal of castling/en passant overwrites in `StockfishService`.
   - `StockfishEngine` adds `PATH` lookup (`shutil.which`), validated depth bounds (`1 <= depth <= 24`), configurable timeout, locking to prevent unbounded contention, and `STATUS_OPPOSITE_CHECK` in `UNRECOVERABLE_MASK`.
   - Remove dead remnants (broken `GeminiVisionDetector` and unused variables).

---

## 4. AI Providers & Dynamic Model Discovery

| Provider | Models Endpoint (`GET`) | Chat Endpoint (`POST`) | Authentication | Streaming | Chat Filtering | CORS Notes (Direct vs. Backend Proxy) |
|---|---|---|---|---|---|---|
| **OpenAI** | `https://api.openai.com/v1/models` | `/v1/chat/completions` | `Authorization: Bearer <key>` | SSE (`stream: true`) | Exclude `embedding`, `whisper`, `tts`, `dall-e`, `moderation`, `omni-moderation`, `babbage`, `davinci` | Blocked in browser -> **via Backend Proxy** |
| **OpenAI-Compatible / Custom** | `<baseUrl>/models` | `<baseUrl>/chat/completions` | `Authorization: Bearer <key>` (optional) | SSE (`stream: true`) | Same heuristic filter + manual fallback | Varies -> **via Backend Proxy** |
| **Groq** | `https://api.groq.com/openai/v1/models` | `/openai/v1/chat/completions` | `Authorization: Bearer <key>` | SSE (`stream: true`) | Exclude `whisper`, `guard`, `playai-tts` | Restricted -> **via Backend Proxy** |
| **OpenRouter** | `https://openrouter.ai/api/v1/models` | `/api/v1/chat/completions` | `Authorization: Bearer <key>` | SSE (`stream: true`) | Use `architecture.modality` metadata (text) | Allows CORS -> **unified via Backend Proxy** |
| **Ollama (Local)** | `<baseUrl>/api/tags` (default `http://localhost:11434`) | `<baseUrl>/api/chat` | None (optional Bearer) | NDJSON stream -> normalized to SSE | Exclude models containing `embed` in name | Requires `OLLAMA_ORIGINS` in browser -> **via Backend Proxy** |
| **Anthropic** | `https://api.anthropic.com/v1/models` | `https://api.anthropic.com/v1/messages` | `x-api-key: <key>` + `anthropic-version: 2023-06-01` | SSE (`stream: true`, `content_block_delta`) | All `type: "model"` models (Claude) | Requires special header in browser -> **via Backend Proxy** |
| **Google Gemini** | `https://generativelanguage.googleapis.com/v1beta/models` | `/v1beta/models/{model}:streamGenerateContent?alt=sse` | `x-goog-api-key: <key>` | SSE (`alt=sse`) | Filter `supportedGenerationMethods` includes `generateContent` | Allows CORS -> **unified via Backend Proxy** |

**Dynamic discovery rules:**
- No provider relies on a static hardcoded list as its primary source.
- Discovered models are cached in session memory (keyed by `provider + baseUrl + keyHash`) with a **Refresh** button and a **Manual Model ID** input as fallback when `/models` is unavailable on a custom server.

---

## 5. Concurrency & Consistency Strategy

1. **Independent channels:** One `AbortController` + `requestId` for Stockfish analysis and a separate independent one for AI chat/streaming.
2. **Anti-staleness protocol:**
   ```js
   const reqId = ++latestRequestIdRef.current;
   abortControllerRef.current?.abort();
   const controller = new AbortController();
   abortControllerRef.current = controller;
   // ... await fetch(..., { signal: controller.signal })
   if (reqId !== latestRequestIdRef.current) return; // Discard stale response
   ```
3. **Safe `finally` cleanup:** Only executes `setIsLoading(false)` and `abortControllerRef.current = null` if `reqId === latestRequestIdRef.current`.
4. **Rapid FEN changes:** Whenever the board changes or a FEN is imported, any in-flight Stockfish analysis is immediately aborted; if a chat stream tied to the previous position is active, it is cancelled or clearly tagged with the FEN it belongs to.

---

## 6. BYOK Security

- **Default storage:** React in-memory state only (cleared on reload/tab close).
- **Optional persistence:** Checkbox unchecked by default (*"Remember API key in this browser (localStorage)"*) accompanied by an explicit warning about local storage risks (XSS/physical access). A *"Clear saved key"* button is visible when active.
- **Secret redaction:** `sanitizeErrorMessage(msg, secret?)` helper in both frontend and backend replaces any occurrence of API keys (`sk-...`, `gsk_...`, `AIza...`, `sk-ant-...`, or the exact active key value) with `[REDACTED]` prior to rendering or logging.
- **Backend zero-logging:** The AI proxy never logs `Authorization`, `x-api-key`, `x-goog-api-key` headers or `api_key` fields.
- **SSRF / Custom Base URL:** Validate `http://` or `https://` scheme on proxy `base_url` and reject invalid schemes (`file://`, `ftp://`, etc.).

---

## 7. UI/UX Redesign & Project Standardization

- **Official branding:** Application name and page title become **`ChessAI`** (replacing `Chess Vision Fast` in `index.html`, header, titles, FastAPI app title, and `README.md`).
- **Package manager locked to Bun (`bun` 1.3.x):**
  - Migrate `chess-vision-fast/frontend` from `npm` to **`bun`** (`bun.lock` instead of `package-lock.json`).
  - Enforce exclusive Bun usage for future clones/installs via:
    - `"packageManager": "bun@1.3.5"` in `package.json`.
    - `preinstall` script checking `npm_execpath` and aborting with a clear error if `npm`, `yarn`, or `pnpm` is used.
    - Updating `Dockerfile`, `run_frontend.py`, GitHub Actions (`oven-sh/setup-bun`), and `README.md` to use `bun install --frozen-lockfile` and `bun run ...`.
- **Clean light palette:** Primary background `#F8FAFC`, secondary surfaces `#EDF2F7`, cards `#FFFFFF` with `#E2E8F0` borders, primary text `#0F172A`, secondary text `#475569`, primary indigo/emerald accents (`#2563EB` / `#059669` with WCAG AA contrast).
- **Primary hierarchy:**
  1. **Interactive board + EvalBar** (central focus, no badges overlapping squares, `EvalBar` matched to board height).
  2. **FEN bar + Import FEN/PGN button + Upload OCR** (clean and accessible, without taking half the screen).
  3. **Prominent mode selector:** `Stockfish` | `AI` | `Hybrid`.
  4. **Analysis panel (Multi-PV + clickable move history)** and **Contextual chat** with streaming and move-validation badges.
- **Advanced Settings Drawer:** Provider, API Key (BYOK + consent), Base URL, Model Discovery + manual input, Stockfish Depth (`8..22`), AI Temperature (`0.0..1.0`).
