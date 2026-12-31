# Test Plan & QA Strategy — chessAI

> 🌐 [Read in English](../TEST_PLAN.md) | **Español**

> **Estado:** Borrador para aprobación (Fin de Fase 2 — SDD)  
> **Referencia:** [`docs/SPEC.md`](SPEC.md)

---

## 1. Objetivos de Calidad

- Garantizar la estabilidad del análisis con Stockfish, la sanitización FEN y los nuevos flujos de IA/Híbrido/Streaming/BYOK.
- Prevenir regresiones detectadas en [`docs/AUDIT_BASELINE.md`](AUDIT_BASELINE.md) (`AUD-01` a `AUD-16`).
- Ejecutar toda la pirámide de pruebas de forma **determinista y sin API keys personales** en local y CI/CD.

---

## 2. Pirámide de Pruebas y Alcance

### 2.1 Pruebas Unitarias
- **Backend Rust (`cargo test`):**
  - `fen_sanitizer.rs`: validación y sanitización con `shakmaty` incluyendo `OPPOSITE_CHECK`, peones en fila 1/8, enroque, en passant, FEN incompleto y basura.
  - `stockfish.rs`: preservación de FEN completo, formato de scores (cp/mate blancas y negras), límite de profundidad (`1..=24`).
  - `ai/providers.rs`: construcción de requests, headers de autenticación, parsing de respuestas de modelos (filtrado de chat vs no-chat), parsing de chunks SSE/NDJSON y normalización/redacción de errores HTTP (`401`, `403`, `429`, `404`, `500`, timeout) para los 7 tipos de proveedor.
- **Frontend Bun (`bun run test` con Vitest):**
  - `src/lib/chess.js`: `parseImport`, `setFenTurn`, `formatScore` (incl. mate negativo = Black), `evalToWhitePercent`.
  - `src/lib/moveValidator.js`: extracción y validación de jugadas SAN/UCI propuestas por la IA contra un FEN dado (legales vs ilegales vs ambiguas).
  - `src/lib/byokStorage.js`: almacenamiento en memoria por defecto, persistencia solo con consentimiento explícito, limpieza y redacción de secretos en errores.
  - `src/components/ChessBoard.jsx`: click-to-move, cambio de selección, promoción, orientación, roles ARIA y geometría de flechas (caballo vs diagonal).

### 2.2 Pruebas de Integración
- **Backend (`FastAPI TestClient`):**
  - Contratos HTTP y códigos de estado reales (`400`/`422` en FEN inválido/ilegal, `503` si falta Stockfish, `200` en análisis válido).
  - Endpoints proxy IA (`/api/ai/models`, `/api/ai/chat/stream`) con transporte HTTP mockeado (`respx` / `unittest.mock` sobre `httpx.AsyncClient`), verificando que las API keys no se persisten ni se loguean.
  - Integración real con Stockfish local (cuando el binario está disponible) y con `mock_uci_engine.py` en CI.
- **Frontend (`Vitest` + `Testing Library`):**
  - Flujo completo de `AdvancedSettingsDrawer` (selección de proveedor, Fetch Models, caché de sesión, fallback manual).
  - Flujo de modo Híbrido (verificando que los datos de Stockfish se envían al endpoint de chat).
  - Streaming incremental de chunks SSE y botón Cancel/Stop.

### 2.3 Pruebas de Concurrencia y Consistencia
- **Frontend (`Vitest`):**
  - **Respuestas fuera de orden:** Lanzar solicitud #1 (promesa lenta) y luego solicitud #2 (promesa rápida); resolver #2 y después #1 -> verificar que la UI conserva #2 y descarta #1.
  - **Cambios rápidos de FEN:** 5 cambios consecutivos de posición -> verificar que los 4 `AbortSignal` anteriores se abortan y `isLoading` permanece `true` hasta que resuelva la #5.
  - **Cancelación de streaming:** Abortar stream a mitad de chunks -> verificar estado `Cancelled` y ausencia de mutaciones posteriores.
- **Backend (`pytest`):**
  - Solicitudes concurrentes a `/api/best_move` verificando ejecución segura con lock sin corrupción de estado ni crash del motor.

### 2.4 Pruebas E2E Deterministas (`Playwright Test`)
- **Ubicación:** `chess-vision-fast/frontend/e2e/` (configurado con `playwright.config.ts`/`js`).
- **Principios SDET:**
  - Selectores accesibles (`getByRole`, `getByLabel`, `getByTestId` estable solo cuando no exista rol semántico).
  - **Cero `waitForTimeout`**: esperas basadas en estados visibles y respuestas interceptadas.
  - **Interceptación de contratos IA (`page.route`)**: pruebas de descubrimiento de modelos, streaming SSE, modo Híbrido, detección de jugada ilegal de IA y manejo de errores (`401`, `429`, red caída) sin consumir API keys reales.
  - **Flujos críticos:**
    1. Carga inicial + análisis Stockfish real (o mock controlado en CI) + verificación de flecha y líneas.
    2. Tablero interactivo (mover piezas, cambiar turno y mover, navegar historial).
    3. Entrada FEN (válido, incompleto normalizado, corrupto, ilegal `STATUS_OPPOSITE_CHECK` rechazado).
    4. Modos `Stockfish` -> `AI` -> `Hybrid` + streaming + cancelación + guardia de jugada ilegal.
    5. Configuración BYOK (memoria vs localStorage con consentimiento) + descubrimiento dinámico de modelos.
    6. Responsive (`1440x900`, `768x1024`, `390x844`) sin overflow ni solapamiento del tablero.

---

## 3. Golden Dataset (`tests/fixtures/golden_positions.json`)

Dataset compartido (consumible tanto por `pytest` en backend como por `vitest` en frontend) con al menos **12 posiciones representativas** y sus invariantes verificables:

| Categoría | Ejemplo / Caso | Invariantes esperadas |
|---|---|---|
| Posición inicial | `rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1` | Válida, 20 jugadas legales, evaluación cercana a igualdad (`-100..+150 cp`). |
| Mate en 1 (Blancas) | `6k1/5ppp/8/8/8/8/5PPP/3R2K1 w - - 0 1` | Válida, mejor jugada `Rd8#` (`d1d8`), `mate == +1`, etiqueta `White`. |
| Mate en 1 (Negras) | `3r2k1/5ppp/8/8/8/8/5PPP/6K1 b - - 0 1` | Válida, mejor jugada `Rd1#` (`d8d1`), `mate == -1`, etiqueta `Black`. |
| Ahogado (Stalemate) | `7k/5Q2/6K1/8/8/8/8/8 b - - 0 1` | Válida, 0 jugadas legales, estado `stalemate`, sin crash del motor. |
| Enroque disponible | `r3k2r/8/8/8/8/8/8/R3K2R w KQkq - 0 1` | Válida, derechos `KQkq` preservados intactos tras sanitización y análisis. |
| Promoción | `8/4P1k1/8/8/8/8/8/4K3 w - - 0 1` | Válida, mejor jugada es promoción (`e7e8q` / `e8=Q`). |
| Captura al paso | `rnbqkbnr/ppp1p1pp/8/3pPp2/8/8/PPPP1PPP/RNBQKBNR w KQkq f6 0 3` | Válida, casilla `f6` preservada, `exf6` legal. |
| Posición con jaque | `4k3/8/8/8/8/8/4r3/4K3 w - - 0 1` | Válida, blancas en jaque, solo respuestas legales al jaque permitidas. |
| FEN incompleto | `rnbqkbnr/pppppppp/8/8/4P3/8/PPPP1PPP/RNBQKBNR` | Normalizado a 6 campos con advertencia, válido tras sanitización. |
| FEN corrupto | `not-a-valid-fen` / `8/8/8/8` | Rechazado con error explícito y HTTP `400`/`422`. |
| Ilegal — Jaque opuesto | `4k3/4Q3/8/8/8/8/8/4K3 w - - 0 1` | Rechazado (`STATUS_OPPOSITE_CHECK`), **nunca** enviado a Stockfish. |
| Ilegal — Sin rey | `8/8/8/8/8/8/8/4K3 w - - 0 1` | Rechazado (`NO_BLACK_KING`). |

---

## 5. Mapeo de Riesgos — Sprint UX, i18n, Dark Mode y Reglas de Tablas (Requisitos 1–9)

| Requisito | Riesgo Crítico | Nivel en Pirámide | Cobertura Planificada |
|---|---|---|---|
| **1. Errores API y filtro de modelos** | Fuga de JSON crudo, `OPENAI_API_KEY`/`user_id` o burbuja vacía en error; modelos solo *tool calling* (`scaledown/toolcall:free`) seleccionables. | Unit (Vitest + Rust) + E2E (Playwright) | Tabla `parseProviderError` (`401`/`400 toolcall`/`402`/`429`/`404`/`5xx`/red/JSON corrupto en `es`/`en`), filtro `isCompatibleChatModel`, E2E error `401` sin burbuja vacía. |
| **2. Contexto real + prompt conciso** | Stale closure enviando FEN viejo; fuga de datos Stockfish en modo `AI`; modelo ignorando `system` prompt. | Unit (`coachContext.test.js`) + E2E | Verifica `FEN` exacto, turno, SAN, estado, idioma activo, pie `[Board FEN: ... \| Turn: ... \| Mode: ... \| Lang: ...]`, separación `Hybrid` vs `AI`. |
| **3. Best Move / flecha congelados** | Banner o flecha de posición anterior visibles tras mover o cambiar a `AI`; respuesta tardía sobrescribiendo tablero actual. | Unit (`concurrency.test.js`) + E2E | Invalidation síncrona en jugada/FEN/`Clear`, descarte por `requestId` + `FEN`, envío de `stop` y limpieza al cambiar a `AI`. |
| **4. Visibilidad Best Move por lado** | Mostrar flecha en el turno prohibido o perder preferencia tras recargar. | Unit (`shouldShowBestMove`) + E2E | Matriz `both`/`white`/`black`/`off` × `w`/`b` + recarga de página validando `localStorage`. |
| **5. Botón unificado `Analyze`/`Stop` + `Auto-analyze`** | Doble botón redundante o motor corriendo en modo `AI`. | Unit + E2E | Toggle `Auto-analyze` persistido, transición `Analyze` → `Stop` → `Stopped`, oculto/deshabilitado en `AI`. |
| **6. Eliminación `OCR Upload` / `Export PGN`** | Código muerto o botones residuales en la barra de acciones. | Lint + E2E | Eliminación de `UploadImage.jsx` e imports muertos; E2E confirma ausencia de ambos botones y presencia de `Clear` + orientación. |
| **7. Dark Mode** | Contraste ilegible o pérdida de tema al recargar. | Unit (`useTheme`) + E2E + Playwright MCP | Persistencia en `localStorage`, fallback `prefers-color-scheme`, capturas claro/oscuro. |
| **8. i18n (`EN` / `ES`)** | Textos mezclados o idioma del coach desincronizado. | Unit (`translations` + `parseProviderError`) + E2E + MCP | Selector `EN / ES` persistido, traducción completa de UI/errores/tablas e idioma en payload del coach. |
| **9. Fin de partida y tablas** | Permitir jugadas tras ahogado/material insuficiente o dejar Stockfish corriendo. | Golden Dataset (21 posiciones) + Rust + Vitest + E2E | `stalemate`, `K vs K`, `K+B vs K`, `K+N vs K`, `K+B vs K+B` mismo color (tablas) vs distinto color (NO tablas), regla 50 jugadas, triple repetición, bloqueo de tablero y detención de Stockfish. |


1. **Lint + Format:** 0 errores (`eslint` en frontend, `ruff` en backend).
2. **Unit + Golden + Integration:** 100% pasando en `pytest` y `vitest`.
3. **E2E Playwright:** 100% pasando de forma determinista con HTML report generado.
4. **Cobertura:** Reporte real medido con `pytest-cov` y `@vitest/coverage-v8`, priorizando módulos críticos (`fen_sanitizer`, `ai/providers`, `moveValidator`, hooks de concurrencia).
5. **Auditoría de pruebas:** Documentada en `docs/AI_TEST_AUDIT.md` con defectos reales detectados y corregidos.
6. **CI/CD:** Workflow de GitHub Actions verificado en ejecución real (o documentado si no se autoriza push).
