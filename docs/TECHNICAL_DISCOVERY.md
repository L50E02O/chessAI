# Technical Discovery — chessAI (`chess-vision-fast`)

> 🌐 **English** | [Leer en Español](es/TECHNICAL_DISCOVERY.md)

> **Date:** 2026-12-30  
> **Working branch:** `feat/sdd-modernization-qa` (branched from `master` at commit `fa37581`)  
> **Scope:** Comprehensive inspection of the actual repository without modifying application source code.

---

## 1. Tech Stack

### Backend (`chess-vision-fast/backend`)
- **Runtime:** Python 3.13.14 in the local environment (`Dockerfile` declares `python:3.12-slim`).
- **Web framework:** `fastapi[all]`, `uvicorn[standard]`, `python-multipart`.
- **Chess engine & logic:** `python-chess`, local Stockfish binary (`app/bin/stockfish.exe`, ~103 MB).
- **Computer vision:** `opencv-python`, `numpy`, `Pillow` + 12 PNG templates from the chess.com *neo* piece set (`app/assets/pieces/*.png`).
- **Configuration:** `pydantic`, `pydantic-settings`.
- **Testing:** `pytest` (v9.1.1 local), `httpx` (via `fastapi.testclient`).
- **Note:** All dependencies in `requirements.txt` and `requirements-dev.txt` are **unpinned**.

### Frontend (`chess-vision-fast/frontend`)
- **Runtime / Bundler:** Node.js v22.19.0, Vite `^5.0.0`, ESM (`"type": "module"`). Plain JavaScript/JSX (**no TypeScript**).
- **UI:** React `^18.3.0`, ReactDOM `^18.3.0`, Tailwind CSS `^3.4.5`, PostCSS `^8.4.28`, Autoprefixer `^10.4.15`.
- **Client-side chess logic:** `chess.js` `^1.4.0`.
- **Testing:** Vitest `^2.1.9`, `jsdom` `^25.0.1`, `@testing-library/react` `^16.3.3`, `@testing-library/jest-dom` `^6.9.1`, `@testing-library/user-event` `^14.6.7`.
- **Missing tooling:** No linter (ESLint/Biome), no formatter (Prettier), no typechecker (TypeScript/JSDoc), no Playwright E2E configured in the repository.

---

## 2. Current Architecture

```mermaid
flowchart LR
    subgraph Browser["Frontend (React 18 + Vite :5173)"]
        App["App.jsx (Monolithic State + UI)"]
        CB["ChessBoard.jsx + ChessPiece.jsx"]
        EB["EvalBar.jsx"]
        IM["ImportModal.jsx"]
        UI["UploadImage.jsx"]
        CL["lib/chess.js (chess.js wrapper)"]
        API["services/api.js (fetch)"]

        App --> CB
        App --> EB
        App --> IM
        App --> UI
        App --> CL
        App --> API
        UI --> API
        IM --> CL
    end

    subgraph Server["Backend (FastAPI + Uvicorn :8000)"]
        Main["app/main.py (CORS *, /health)"]
        Routes["app/api/routes.py"]
        San["app/fen_sanitizer.py"]
        Det["app/cv_detector.py + app/fen.py + app/overlay.py"]
        Svc["app/services/stockfish_service.py (Global Singleton)"]
        Eng["app/stockfish_engine.py"]
        SF[("Stockfish Binary (new subprocess per request)")]

        Main --> Routes
        Routes --> San
        Routes --> Det
        Routes --> Svc
        Svc --> Eng
        Eng --> SF
    end

    API -- "HTTP JSON / Multipart" --> Main
```

---

## 3. Initialization Flow

1. **Backend (`app/main.py:1-25`):**
   - Instantiates `settings = get_settings()` on import (unused variable).
   - Creates `FastAPI(title='Chess Vision Fast', version='0.1.0')` **without `lifespan`** or startup/shutdown hooks.
   - Registers `CORSMiddleware` with `allow_origins=["*"]` and `allow_credentials=True` (ignoring `settings.allowed_origins`).
   - Mounts `routes.router` and defines `GET /health`.
   - `StockfishService` is lazily instantiated as a global singleton (`_chess_service`) on the first request to `/api/*`.
2. **Frontend (`src/index.jsx`, `src/App.jsx`):**
   - Mounts `<App />` inside `React.StrictMode`.
   - Initializes `chessGame` with `START_FEN` via `useState(() => new Chess(START_FEN))`.
   - In the single startup `useEffect` (`App.jsx:56-60`), calls `GET /api/engine` to populate `engineName` (silently ignoring any errors).
   - Does not trigger an automatic Stockfish analysis on load; waits for user interaction.

---

## 4. State Management

- **Frontend:** All state lives in `src/App.jsx` (`useState`/`useRef`/`useMemo`) and is passed down via props. It holds a mutable `Chess` instance (`chessGame`) that is mutated in place, which already causes desynchronization when toggling the side to move (`setFenTurn` updates `fen` and `turn` without calling `chessGame.load(newFen)`).
- **Backend:** Global in-memory singleton `_chess_service` (`app/api/routes.py:22-34`) with no locks, no per-session/per-user isolation, and no persistence. Furthermore, `StockfishService.analyze_position` stores Stockfish's **recommended moves** in `move_history_uci` as if they had been played on the board.

---

## 5. Core Components & Navigation

- `src/App.jsx` (~785 lines): Header, quick configuration bar, `Board` / `OCR` tabs, board + evaluation + lines/moves panel layout, bottom status bar, info modal.
- `src/components/ChessBoard.jsx` + `ChessPiece.jsx`: 8x8 board with click-to-move (no drag-and-drop), cburnett-style SVG pieces, SVG best-move arrow, and floating badge.
- `src/components/EvalBar.jsx`: Vertical advantage bar in centipawns/mate.
- `src/components/ImportModal.jsx`: Modal for importing FEN or PGN + 4 hardcoded presets.
- `src/components/UploadImage.jsx`: File picker upload, drag-and-drop, and global `Ctrl+V` paste.
- **Navigation:** SPA without a router. Two tabs in the header (`board` / `ocr`), but `UploadImage` is rendered outside the `activeTab` conditional, so switching to `ocr` only hides the board.

---

## 6. Stockfish Integration

- **Discovery (`app/stockfish_engine.py:26-49`):** Searches `STOCKFISH_PATH`, `app/bin/stockfish.exe` (present on disk), 4 hardcoded Windows paths, and `~/Downloads`. If not found on Windows and `auto_download=True`, downloads the zip from GitHub *latest* without checksum verification. **Does not search `PATH` (`shutil.which`)**.
- **Execution (`stockfish_engine.py:113-174`):** Spawns and terminates a **new Stockfish subprocess on every request** (`SimpleEngine.popen_uci`), with `multipv=3`, `Limit(depth=depth or 15)`, and PV truncated to 8 plies.
- **Critical limitations:** No pool/persistent process, no upper bound on `depth`, no `time` limit, no UCI cancellation (`stop`), no real `Threads`/`Hash` configuration (the frontend displays hardcoded `Threads: 4 / Hash: 256MB` and a `1.2M nps` fallback).

---

## 7. Image Processing & FEN Conversion

- `app/cv_detector.py` implements classical OpenCV detection: 4 quadrilateral localization strategies -> `480x480` warp -> luminance alternation check -> k-means for empty square colors -> `cv2.matchTemplate` against 12 PNG templates (`chess.com` *neo* theme).
- **Limitations:** Coupled to the 2D *neo* theme; if a single occupied square falls below `0.5` confidence, the entire detection fails; the auto-orientation heuristic fails in middlegames/endgames; always produces `active_color='w'` and `castling='KQkq'`.
- **Overlay bug (`app/overlay.py:20-25, 44-49`):** Only indexes occupied squares, so non-capture moves fail to draw an arrow.

---

## 8. FEN Validation & Sanitization

- **Backend (`app/fen_sanitizer.py`):** Fills missing fields (`w - - 0 1`), attempts to repair pawns on ranks 1/8 when a piece deficit exists, prunes impossible castling rights, and validates against `python-chess`'s `UNRECOVERABLE_MASK`.
  - **Gap:** `chess.STATUS_OPPOSITE_CHECK` is **not** in `UNRECOVERABLE_MASK` (accepts illegal positions where the non-moving side is in check).
  - **Gap:** `StockfishService.analyze_position` overwrites castling and en passant after sanitization.
- **Frontend (`src/lib/chess.js`):** Uses `chess.js` (`new Chess(input)` and `loadPgn`), which rejects incomplete or invalid FENs in `ImportModal`, but does not use the sanitizer or surface sanitization warnings to the user.

---

## 9. AI Providers, API Keys & External APIs

- **AI providers:** **Not implemented.** No SDKs or HTTP clients for OpenAI, Anthropic, Google Gemini, Groq, OpenRouter, or Ollama.
- **Legacy remnants:** `app/utils.py` keeps unused `gemini_api_key` and `gemini_model`; `app/detector.py` keeps a dead `GeminiVisionDetector` class that imports a non-existent module (`app/gemini_detector.py`).
- **API key management (BYOK):** **Not implemented.**
- **Streaming / Contextual Chat / Hybrid Mode:** **Not implemented.**
- **Current external communication:** Only optional automatic Stockfish download from GitHub on Windows (`urllib.request.urlretrieve`).

---

## 10. Testing & CI/CD

### Baseline Execution (Real Evidence)
- **Backend (`python -m pytest tests/ -v`):** **60 passed, 0 failed**, 4 warnings (`datetime.utcnow()` deprecation in `routes.py:213` and `starlette.testclient` deprecation).
- **Frontend (`npm run test` with Vitest):** **5 files, 31 passed, 0 failed**.
- **Frontend build (`npm run build`):** **Succeeded** (`dist/assets/index-*.js` 220.99 kB, built in 4.97s).
- **Coverage gaps:** Zero unit/component tests for `ChessBoard.jsx`, `ChessPiece.jsx`, `UploadImage.jsx`, and most `App.jsx` interactions; zero Playwright E2E tests; no dedicated Golden Dataset.
- **GitHub Actions (CI/CD):** `.github/workflows/` directory **does not exist**.

---

## 11. Functional Status Inventory

| Category | Identified Items |
|---|---|
| **Actually works** | FastAPI server + endpoints `/health`, `/api/engine`, `/api/best_move`, `/api/detect`, `/api/detect_and_move`, `/api/context`, `/api/clear_context`; multi-PV analysis with local Stockfish; CV detection on synthetic/*neo*-theme boards; click-to-move React board; valid FEN/PGN import in `ImportModal`; basic move history navigation (`|<`, `<`, `>`, `>|`); existing test suites (60 pytest + 31 vitest). |
| **Partially implemented** | FEN sanitization (omits `STATUS_OPPOSITE_CHECK` and is overwritten by `StockfishService`); request cancellation with `AbortController` (race condition in `finally`/`catch`); responsiveness and accessibility (missing ARIA roles, keyboard navigation, modal focus management, global `select-none`); move history (not clickable, assumes White moves first). |
| **Mocks / Placeholders / Hardcoded** | `Threads: 4` and `Hash: 256MB` displayed in UI without configuring Stockfish; `1.2M nps` fallback; dead `GeminiVisionDetector` class. |
| **Confirmed bugs** | 1) `OCR Dir` selector (`boardOrientation`) ignored when calling `UploadImage`. 2) Turn toggle does not reload `chessGame`, breaking subsequent moves. 3) `AbortController` race condition clears `isLoading` and state of newer requests. 4) `handleOcrResult` does not update `evalScore` (`EvalBar` stays stale). 5) Negative mate label shows `White`. 6) Diagonal arrows curved like knights. 7) `StockfishService` corrupts `move_history_uci` with recommended moves and injects fake en passant. 8) `overlay.py` fails to draw arrows on non-capture moves. 9) Backend and frontend `Dockerfile` have invalid `CMD` syntax and wrong Stockfish path in `docker-compose.yml`. 10) `CORS allow_origins=["*"]` with `allow_credentials=True`. |
| **Requires new implementation** | Analysis modes (`Stockfish` / `AI` / `Hybrid`); decoupled AI adapter architecture (OpenAI, OpenAI-compatible, Groq, OpenRouter, Ollama, Anthropic, Gemini, Custom Base URL); dynamic model discovery; SSE/ReadableStream streaming with cancellation; contextual chat with legal move validation; BYOK security (in-memory by default + explicit consent); deterministic concurrency with `requestId`; modern UI/UX redesign with advanced settings drawer; Golden Dataset; Playwright E2E + QA audit; GitHub Actions CI/CD. |
