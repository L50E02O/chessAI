# Audit Baseline — chessAI (Playwright MCP Real Audit)

> 🌐 **English** | [Leer en Español](es/AUDIT_BASELINE.md)

> **Date:** 2026-12-30  
> **Tooling used:** Playwright MCP (`@playwright/mcp` v0.0.88) against live servers (`http://127.0.0.1:5173` + `http://127.0.0.1:8000`)  
> **Browser console:** 0 JS errors, 0 JS warnings throughout the entire exploration.  
> **Evidence screenshots:** [`docs/screenshots/before/`](screenshots/before/)

---

## 1. Captured Evidence Summary

| File | Verified Scenario |
|---|---|
| `docs/screenshots/before/01-desktop-initial.png` | Initial desktop load (`1440x900`). Board rendered, `Ready`, no AI/mode UI. |
| `docs/screenshots/before/02-stockfish-analysis.png` | Real Stockfish 19 analysis on starting position (`d4 +0.28`, 3 Multi-PV lines). |
| `docs/screenshots/before/03-fen-invalid.png` | Corrupted FEN import (`not-a-valid-fen`) showing alert inside `ImportModal`. |
| `docs/screenshots/before/04-illegal-fen-stockfish-crash.png` | Illegal position import (`4k3/4Q3/8/8/8/8/8/4K3 w - - 0 1`) -> Stockfish crashes (`engine event loop dead`). |
| `docs/screenshots/before/05-black-mate-label-bug.png` | Mate in 1 for Black (`Rd1#`) erroneously labeled as `M-1 White`. |
| `docs/screenshots/before/06-ocr-upload-failure-stale-state.png` | Uploading `examples/board.jpg` -> `0.00` confidence failure, status stuck on `Analyzing image...` with stale evaluation still visible. |
| `docs/screenshots/before/07-mobile-view.png` | Mobile view (`390x844`): `Best Move` badge overlaps the board and `EvalBar` height is misaligned. |
| `docs/screenshots/before/08-tablet-view.png` | Tablet view (`768x1024`): stacked layout with `Upload Image` always visible. |

---

## 2. Findings Matrix (Confirmed Defects)

| ID | Feature | Issue | Severity | Steps to Reproduce | Expected Result | Actual Result |
|---|---|---|---|---|---|---|
| **AUD-01** | FEN Validation + Stockfish | Illegal position with opponent's king in check (`STATUS_OPPOSITE_CHECK`) bypasses both frontend and backend and crashes Stockfish with a raw technical error in the UI. | **Critical** | 1. Open `Import FEN / PGN`. 2. Paste `4k3/4Q3/8/8/8/8/8/4K3 w - - 0 1`. 3. Click `Load Position`. | Validation rejects the illegal position with a friendly message before invoking Stockfish. | FEN is accepted, `POST /api/best_move` returns HTTP `200` with `"Error in analysis: engine event loop dead"`, displayed in header and red banner. |
| **AUD-02** | Analysis Modes / AI / BYOK / Chat | Complete AI provider functionality, dynamic model discovery, streaming, contextual chat, Hybrid mode, and BYOK security do not exist in the repository. | **Critical** | Inspect main screen (`01-desktop-initial.png`) and source code (`App.jsx`, `backend/app/`). | Mode selector (`Stockfish` / `AI` / `Hybrid`), BYOK settings, and contextual chat. | Only Stockfish analysis and OCR exist; no AI integration or chat. |
| **AUD-03** | Concurrency / `AbortController` | Race condition on request cancellation: an aborted request runs `finally` and `catch`, clearing `isLoading`, nulling `abortControllerRef.current`, and overwriting status with `'Analysis cancelled'` while the newer request is still in flight. | **High** | Start an analysis (e.g. depth 20) and immediately change position or depth in `App.jsx:90-149` / `UploadImage.jsx:15-42`. | Previous request is cleanly discarded without affecting active request state or spinner. | Spinner disappears prematurely, new `AbortController` reference is lost, and status shows `'Analysis cancelled'`. |
| **AUD-04** | State After OCR Failure | When OCR detection fails on an image (`examples/board.jpg`), the header stays stuck on `"Analyzing image with Stockfish..."`, the board is replaced by `<img>`, and `EvalBar` / `Live Evaluation` from the previous position remain visible. | **High** | 1. Go to `Upload / Screenshot OCR`. 2. Upload `chess-vision-fast/examples/board.jpg`. | Status transitions to a clear error, board is preserved/restored, and no stale results from prior positions leak. | Header remains `"Analyzing image with Stockfish..."`, red banner shows `Low detection confidence (0.00)`, while `-M1` and `1. Rd1#` remain visible. |
| **AUD-05** | `Turn` Selector + Board | Toggling the turn in the top bar (`White`/`Black`) updates `fen` and `turn` but does not call `chessGame.load(newFen)`, desynchronizing the internal `chess.js` instance. | **High** | 1. From starting position, click `Black` under `Turn`. 2. Attempt to move a Black piece on the board. | Board allows moving Black pieces according to the new turn. | `chessGame` still expects White to move and silently rejects Black moves. |
| **AUD-06** | Evaluation Label (Mate) | Forced mate for Black is displayed as `M-1 White` in the board badge and `Live Evaluation`. | **High** | Import `3r2k1/5ppp/8/8/8/8/5PPP/6K1 b - - 0 1` and observe evaluation. | Display `-M1 Black` (or `M1 Black`) indicating decisive advantage for Black. | Displays `Best Move: Rd1# (M-1 White)` and `M-1 White` in `Live Evaluation` (`App.jsx:115-117` evaluates `score.cp ?? 0 >= 0`). |
| **AUD-07** | `OCR Dir` Selector | The `OCR Dir` control (`Auto`/`Front`/`Back`) is completely ignored on image upload; `orientation=front` (or `back` based on `flipped`) is always sent. | **High** | Leave `OCR Dir` on `Auto`, upload `examples/board.jpg`, and inspect network traffic. | Send `orientation=auto` in `POST /api/detect_and_move`. | Network log confirms `POST /api/detect_and_move?orientation=front&turn=b&depth=15`. |
| **AUD-08** | Backend Stockfish + Context | `StockfishService.analyze_position` overwrites FEN castling/en passant, inserts *recommended* moves (not played moves) into `move_history_uci`, and spawns a new Stockfish subprocess per request with no lock or timeout. | **High** | Review `app/services/stockfish_service.py:88-107` and `app/stockfish_engine.py:123-174`. | Preserve valid FEN, isolate history per session, reuse/protect engine with timeout and cancellation. | Global history mutated with suggestions, potential illegal en passant injection, and DoS risk from unbounded concurrent Stockfish processes. |
| **AUD-09** | Backend Security (CORS & Errors) | `CORSMiddleware` hardcodes `allow_origins=["*"]` with `allow_credentials=True`; routes return HTTP `200` on errors with raw `str(e)`. | **High** | Inspect `app/main.py:12-18`, `app/api/routes.py`, and network requests #26/#28. | Respect `ALLOWED_ORIGINS` without `*` + credentials; return proper 4xx/5xx HTTP status codes and sanitized messages. | All business/engine errors return HTTP `200 OK` with internal details. |
| **AUD-10** | Frontend FEN Sanitization | Incomplete FEN (`rnbqkbnr/pppppppp/8/8/4P3/8/PPPP1PPP/RNBQKBNR`) is rejected with a duplicated prefix `"Invalid FEN: Invalid FEN: must contain six space-delimited fields"`. | **Medium** | Paste a piece-placement-only FEN into `Import FEN / PGN` and click `Load Position`. | Automatically normalize/sanitize incomplete FEN (or show a clear error without duplicated prefix). | Rejected with duplicated error text even though the backend supports normalizing incomplete FENs. |
| **AUD-11** | Accessibility (A11y) | All 64 board squares and the copy-FEN button are `<div>` elements without `role="button"`, `tabIndex`, or `aria-label`; modals lack `role="dialog"`, `aria-modal`, and `Escape` dismissal; global `select-none` prevents copying text; `lang="es"` with English UI. | **Medium** | Inspect accessibility tree (`r1`, `r3`) and test keyboard navigation. | Interactive controls operable via keyboard, clear ARIA labels, and accessible modals. | Snapshot confirms 64 unlabeled `generic [cursor=pointer]` nodes and modal rendered as `generic`. |
| **AUD-12** | UI / Responsive (Mobile) | At `390x844`, the floating `Best Move` badge covers the top rank of the board (including pieces) and `EvalBar` (`h-[380px]`) overflows vertically relative to the board. | **Medium** | Resize viewport to `390x844` after an analysis (`07-mobile-view.png`). | Badge positioned outside the piece area and `EvalBar` matched to actual board height. | Badge covers squares `d8-g8` and `EvalBar` is taller than the board. |
| **AUD-13** | Tabs & Navigation | Switching to `Upload / Screenshot OCR` only hides the board; `Upload Image` is already permanently visible in the `Interactive Board` tab. | **Medium** | Toggle between `Interactive Board` and `Upload / Screenshot OCR`. | Each tab/view renders its dedicated content without visual duplication. | `UploadImage` is rendered outside the `activeTab` conditional. |
| **AUD-14** | Stale `ImportModal` State | Reopening `Import FEN / PGN` retains the text and error from the previous session. | **Low** | Import a FEN, then reopen `Import FEN / PGN`. | Modal opens clean (or provides an explicit clear action). | Retains `4k3/4Q3/8/8/8/8/8/4K3 w - - 0 1` pre-populated. |
| **AUD-15** | Hardcoded Telemetry | Top bar displays static `Threads: 4` and `Hash: 256MB` values that do not match actual Stockfish configuration. | **Low** | Inspect `App.jsx:453-456` and `stockfish_engine.py`. | Display real engine telemetry or remove fabricated values. | Static hardcoded values in JSX. |
| **AUD-16** | Diagonal Arrows & Overlay | In `ChessBoard.jsx:90`, diagonal bishop/queen moves (≥2 squares) match the knight condition and render curved; in backend `overlay.py:20-25`, non-capture moves fail to draw an arrow. | **Low** | Analyze a position whose best move is a ≥2-square diagonal, or run overlay on a non-capture move. | Straight arrow for linear/diagonal moves and curved arrow only for knights. | Incorrect geometry check curves diagonals; `overlay.py` omits empty destination squares. |

---

## 3. Classification: Confirmed vs. Suspected vs. Unverifiable

- **Confirmed (direct browser + code evidence):** `AUD-01` through `AUD-16`.
- **Suspected (pending targeted test in Phase 3):**
  - `UploadImage` behavior when pasting with `Ctrl+V` while `ImportModal` is open (the global `document.addEventListener('paste')` listener would intercept paste events).
  - History loss when exporting PGN after using `<` / `>` navigation buttons (`goToMove` calls `chessGame.load(targetFen)`).
- **Unverifiable in baseline state:**
  - Live connectivity with AI providers (OpenAI, Groq, OpenRouter, Ollama, Anthropic, Gemini) and streaming, as they are **not yet implemented** in the codebase.
  - GitHub Actions CI/CD pipeline, as `.github/workflows/` **does not exist**.
