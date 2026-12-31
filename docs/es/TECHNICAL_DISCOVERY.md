# Technical Discovery — chessAI (`chess-vision-fast`)

> 🌐 [Read in English](../TECHNICAL_DISCOVERY.md) | **Español**

> **Fecha:** 2026-12-30  
> **Rama de trabajo:** `feat/sdd-modernization-qa` (creada desde `master` en commit `fa37581`)  
> **Alcance:** Inspección integral del repositorio real sin modificar código fuente de la aplicación.

---

## 1. Stack Tecnológico

### Backend (`chess-vision-fast/backend`)
- **Runtime:** Python 3.13.14 en el entorno local (`Dockerfile` declara `python:3.12-slim`).
- **Framework web:** `fastapi[all]`, `uvicorn[standard]`, `python-multipart`.
- **Motor y lógica de ajedrez:** `python-chess`, binario local de Stockfish (`app/bin/stockfish.exe`, ~103 MB).
- **Visión por computador:** `opencv-python`, `numpy`, `Pillow` + 12 plantillas PNG del set *neo* de chess.com (`app/assets/pieces/*.png`).
- **Configuración:** `pydantic`, `pydantic-settings`.
- **Pruebas:** `pytest` (v9.1.1 local), `httpx` (via `fastapi.testclient`).
- **Nota:** Todas las dependencias en `requirements.txt` y `requirements-dev.txt` están **sin fijar versiones (unpinned)**.

### Frontend (`chess-vision-fast/frontend`)
- **Runtime / Bundler:** Node.js v22.19.0, Vite `^5.0.0`, ESM (`"type": "module"`). JavaScript/JSX puro (**sin TypeScript**).
- **UI:** React `^18.3.0`, ReactDOM `^18.3.0`, Tailwind CSS `^3.4.5`, PostCSS `^8.4.28`, Autoprefixer `^10.4.15`.
- **Lógica de ajedrez en cliente:** `chess.js` `^1.4.0`.
- **Pruebas:** Vitest `^2.1.9`, `jsdom` `^25.0.1`, `@testing-library/react` `^16.3.3`, `@testing-library/jest-dom` `^6.9.1`, `@testing-library/user-event` `^14.6.7`.
- **Herramientas faltantes:** Sin linter (ESLint/Biome), sin formateador (Prettier), sin typecheck (TypeScript/JSDoc), sin Playwright E2E configurado en el repositorio.

---

## 2. Arquitectura Actual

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

## 3. Flujo de Inicialización

1. **Backend (`app/main.py:1-25`):**
   - Instancia `settings = get_settings()` al importar (variable no utilizada).
   - Crea `FastAPI(title='Chess Vision Fast', version='0.1.0')` **sin `lifespan`** ni hooks de startup/shutdown.
   - Registra `CORSMiddleware` con `allow_origins=["*"]` y `allow_credentials=True` (ignorando `settings.allowed_origins`).
   - Monta `routes.router` y define `GET /health`.
   - `StockfishService` se crea perezosamente como singleton global (`_chess_service`) en la primera petición a `/api/*`.
2. **Frontend (`src/index.jsx`, `src/App.jsx`):**
   - Monta `<App />` dentro de `React.StrictMode`.
   - Inicializa `chessGame` con `START_FEN` mediante `useState(() => new Chess(START_FEN))`.
   - En el único `useEffect` de arranque (`App.jsx:56-60`), llama `GET /api/engine` para poblar `engineName` (ignorando silenciosamente cualquier error).
   - No lanza análisis automático de Stockfish al cargar; espera interacción del usuario.

---

## 4. Gestión de Estado

- **Frontend:** Todo el estado reside en `src/App.jsx` (`useState`/`useRef`/`useMemo`) y se pasa por props. Mantiene una instancia mutable de `Chess` (`chessGame`) que se muta in-place, lo que ya produce desincronización al cambiar el turno (`setFenTurn` actualiza `fen` y `turn` sin ejecutar `chessGame.load(newFen)`).
- **Backend:** Singleton global `_chess_service` en memoria (`app/api/routes.py:22-34`) sin locks, sin aislamiento por sesión/usuario y no persistente. Además, `StockfishService.analyze_position` guarda las **jugadas recomendadas** por Stockfish en `move_history_uci` como si hubieran sido jugadas reales.

---

## 5. Componentes Principales y Navegación

- `src/App.jsx` (~785 líneas): Header, barra de configuración rápida, pestañas `Board` / `OCR`, layout de tablero + evaluación + panel de líneas/movimientos, barra inferior de estado, modal de información.
- `src/components/ChessBoard.jsx` + `ChessPiece.jsx`: Tablero 8x8 con click-to-move (sin drag-and-drop), piezas SVG estilo cburnett, flecha SVG de mejor jugada y badge flotante.
- `src/components/EvalBar.jsx`: Barra vertical de ventaja en centipeones/mate.
- `src/components/ImportModal.jsx`: Modal para importar FEN o PGN + 4 presets fijos.
- `src/components/UploadImage.jsx`: Subida por selector, drag-and-drop y pegado global `Ctrl+V`.
- **Navegación:** SPA sin router. Dos pestañas en header (`board` / `ocr`), pero `UploadImage` está fuera del condicional de `activeTab`, por lo que cambiar a `ocr` solo oculta el tablero.

---

## 6. Integración con Stockfish

- **Descubrimiento (`app/stockfish_engine.py:26-49`):** Busca en `STOCKFISH_PATH`, `app/bin/stockfish.exe` (presente en disco), 4 rutas fijas de Windows y `~/Downloads`. Si no existe en Windows y `auto_download=True`, descarga el zip desde GitHub *latest* sin verificación de checksum. **No busca en `PATH` (`shutil.which`)**.
- **Ejecución (`stockfish_engine.py:113-174`):** Lanza y cierra un **subproceso nuevo de Stockfish por cada petición** (`SimpleEngine.popen_uci`), con `multipv=3`, `Limit(depth=depth or 15)` y PV truncada a 8 plies.
- **Limitaciones críticas:** Sin pool/proceso persistente, sin límite superior en `depth`, sin `time` limit, sin cancelación UCI (`stop`), sin configuración real de `Threads`/`Hash` (el frontend muestra `Threads: 4 / Hash: 256MB` hardcodeados y `1.2M nps` de fallback).

---

## 7. Procesamiento de Imágenes y Conversión a FEN

- `app/cv_detector.py` implementa detección clásica con OpenCV: 4 estrategias de localización de cuadrilátero -> warp `480x480` -> verificación de alternancia de luminancia -> k-means para colores de casillas vacías -> `cv2.matchTemplate` contra 12 plantillas PNG (`chess.com` tema *neo*).
- **Limitaciones:** Acoplado al tema *neo* 2D; si una sola casilla ocupada no supera confianza `0.5`, falla toda la detección; la heurística de orientación automática falla en medio juego/final; siempre produce `active_color='w'` y `castling='KQkq'`.
- **Bug en overlay (`app/overlay.py:20-25, 44-49`):** Solo indexa casillas ocupadas, por lo que en jugadas sin captura no dibuja flecha.

---

## 8. Validación y Sanitización FEN

- **Backend (`app/fen_sanitizer.py`):** Rellena campos faltantes (`w - - 0 1`), intenta reparar peones en filas 1/8 si existe déficit de piezas, poda derechos de enroque imposibles y valida contra `UNRECOVERABLE_MASK` de `python-chess`.
  - **Brecha:** `chess.STATUS_OPPOSITE_CHECK` **no** está en `UNRECOVERABLE_MASK` (acepta posiciones ilegales donde el bando que no mueve está en jaque).
  - **Brecha:** `StockfishService.analyze_position` sobreescribe enroque y en passant después de la sanitización.
- **Frontend (`src/lib/chess.js`):** Usa `chess.js` (`new Chess(input)` y `loadPgn`), que rechaza FEN incompletos o inválidos en `ImportModal`, pero no usa el sanitizador ni expone advertencias de sanitización al usuario.

---

## 9. Integración con Proveedores de IA, API Keys y APIs Externas

- **Proveedores de IA:** **No implementados.** No hay SDKs ni clientes HTTP para OpenAI, Anthropic, Google Gemini, Groq, OpenRouter u Ollama.
- **Restos legacy:** `app/utils.py` conserva `gemini_api_key` y `gemini_model` sin uso; `app/detector.py` conserva una clase muerta `GeminiVisionDetector` que importa un módulo inexistente (`app/gemini_detector.py`).
- **Gestión de API keys (BYOK):** **No implementada.**
- **Streaming / Chat contextual / Modo Híbrido:** **No implementados.**
- **Comunicación externa actual:** Solo descarga automática opcional de Stockfish desde GitHub en Windows (`urllib.request.urlretrieve`).

---

## 10. Sistema de Pruebas y CI/CD

### Estado inicial ejecutado (evidencia real)
- **Backend (`python -m pytest tests/ -v`):** **60 passed, 0 failed**, 4 warnings (deprecation de `datetime.utcnow()` en `routes.py:213` y deprecation de `starlette.testclient`).
- **Frontend (`npm run test` con Vitest):** **5 archivos, 31 passed, 0 failed**.
- **Frontend build (`npm run build`):** **Exitoso** (`dist/assets/index-*.js` 220.99 kB, built in 4.97s).
- **Cobertura faltante:** Cero pruebas unitarias/componente para `ChessBoard.jsx`, `ChessPiece.jsx`, `UploadImage.jsx` y la mayoría de interacciones de `App.jsx`; cero pruebas E2E con Playwright; sin Golden Dataset dedicado.
- **GitHub Actions (CI/CD):** **No existe** directorio `.github/workflows/`.

---

## 11. Inventario de Estado Funcional

| Categoría | Elementos identificados |
|---|---|
| **Funciona realmente** | Servidor FastAPI + endpoints `/health`, `/api/engine`, `/api/best_move`, `/api/detect`, `/api/detect_and_move`, `/api/context`, `/api/clear_context`; análisis multi-PV con Stockfish local; detección CV en tableros sintéticos/tema *neo*; tablero React click-to-move; importación FEN/PGN válida en `ImportModal`; navegación básica de historial (`|<`, `<`, `>`, `>|`); suites existentes (60 pytest + 31 vitest). |
| **Implementación parcial** | Sanitización FEN (omite `STATUS_OPPOSITE_CHECK` y es sobreescrita por `StockfishService`); cancelación de peticiones con `AbortController` (tiene condición de carrera en `finally`/`catch`); responsividad y accesibilidad (faltan roles ARIA, teclado, foco en modales, `select-none` global); historial de movimientos (no clickable, asume blancas primero). |
| **Mocks / Placeholders / Hardcoded** | `Threads: 4` y `Hash: 256MB` mostrados en UI sin configurar Stockfish; fallback `1.2M nps`; clase muerta `GeminiVisionDetector`. |
| **Con errores confirmados** | 1) Selector `OCR Dir` (`boardOrientation`) ignorado al llamar `UploadImage`. 2) Cambio de turno no recarga `chessGame`, rompiendo movimientos posteriores. 3) Race condition en `AbortController` borra `isLoading` y estado de peticiones nuevas. 4) `handleOcrResult` no actualiza `evalScore` (`EvalBar` queda obsoleto). 5) Etiqueta de mate negativo muestra `White`. 6) Flechas diagonales curvadas como caballo. 7) `StockfishService` corrompe `move_history_uci` con jugadas recomendadas e inyecta en passant falso. 8) `overlay.py` no dibuja flecha en jugadas sin captura. 9) `Dockerfile` (backend y frontend) con sintaxis `CMD` inválida y ruta de Stockfish errónea en `docker-compose.yml`. 10) `CORS allow_origins=["*"]` con `allow_credentials=True`. |
| **Requiere implementación nueva** | Modos de análisis (`Stockfish` / `IA` / `Híbrido`); arquitectura desacoplada de adaptadores IA (OpenAI, OpenAI-compatible, Groq, OpenRouter, Ollama, Anthropic, Gemini, Custom Base URL); descubrimiento dinámico de modelos; streaming SSE/ReadableStream con cancelación; chat contextualizado con validación de jugadas legales; seguridad BYOK (memoria por defecto + consentimiento explícito); concurrencia determinista con `requestId`; rediseño UI/UX moderno con drawer de configuración avanzada; Golden Dataset; Playwright E2E + auditoría QA; CI/CD con GitHub Actions. |
