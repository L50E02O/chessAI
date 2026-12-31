# Functional & Technical Specification — chessAI

> 🌐 [Read in English](../SPEC.md) | **Español**

> **Estado:** Borrador para aprobación (Fin de Fase 2 — SDD)  
> **Base:** Hallazgos de [`docs/TECHNICAL_DISCOVERY.md`](TECHNICAL_DISCOVERY.md) y [`docs/AUDIT_BASELINE.md`](AUDIT_BASELINE.md)

---

## 1. Problema y Alcance

`chessAI` (`chess-vision-fast`) cuenta actualmente con un núcleo funcional de análisis local con Stockfish y detección CV de capturas, pero presenta:
1. Errores críticos de validación FEN (posiciones con jaque opuesto crashean Stockfish), concurrencia (`AbortController` con race condition), sincronización de estado (`Turn` toggle, OCR fallido) y seguridad (`CORS *` con credenciales, HTTP 200 en errores).
2. Ausencia total de capacidades de IA desacopladas (BYOK, descubrimiento dinámico de modelos, streaming, chat contextualizado, modo Híbrido Stockfish + LLM con validación de jugadas legales).
3. Interfaz sobrecargada en modo oscuro con problemas de accesibilidad y solapamientos en móvil.
4. Ausencia de pruebas E2E con Playwright, Golden Dataset y pipeline CI/CD.

El objetivo es evolucionar `chessAI` preservando sus funcionalidades reales (tablero interactivo, importación FEN/PGN, OCR de imágenes, Stockfish local) e incorporando una arquitectura limpia, modular, verificable y demostrable para portafolio QA Automation / SDET.

---

## 2. Matriz de Criterios de Aceptación (20 Criterios)

| ID | Descripción | Prioridad | Resultado esperado | Método de verificación | Evidencia necesaria |
|---|---|---|---|---|---|
| **AC-01** | **Carga inicial** | Crítica | La app carga sin errores de consola/red, muestra el tablero en posición inicial, consulta `/api/engine` y refleja el estado real del motor Stockfish. | Playwright E2E + Playwright MCP | Screenshot + log de consola (0 errores) + test E2E. |
| **AC-02** | **Tablero interactivo** | Crítica | Permite mover piezas legales (click-to-move con resaltado de casillas legales, enroque, captura al paso y selección de promoción), girar tablero, navegar historial clickeando jugadas y sincronizar el cambio de turno con `chess.js`. | Vitest + Playwright E2E | Tests de componente/E2E verificando movimientos, turno y navegación. |
| **AC-03** | **Entrada manual FEN / PGN** | Crítica | El usuario puede introducir FEN o PGN desde un control accesible; FEN/PGN válidos actualizan tablero e historial; errores muestran feedback claro sin prefijos duplicados y el modal se reinicia limpio al reabrirse. | Vitest + Playwright E2E | Tests de `ImportModal` + E2E con FEN válido/inválido y PGN. |
| **AC-04** | **Sanitización FEN** | Crítica | FEN incompletos (p. ej. solo tablero) se normalizan con advertencias visibles; FEN corruptos o posiciones ilegales (sin rey, múltiples reyes, peones en fila 1/8 sin déficit, **jaque opuesto `STATUS_OPPOSITE_CHECK`**, en passant inválido) son rechazados con HTTP 400/422 y mensaje legible sin crashear Stockfish. | Pytest (Golden Dataset) + Vitest + E2E | Suite Golden Dataset pasando 100% + prueba de rechazo sin crash. |
| **AC-05** | **Importación de imágenes (OCR)** | Alta | Subir, arrastrar o pegar una imagen respeta el selector `OCR Dir` (`auto`/`front`/`back`), muestra resultado o error limpio sin dejar estado pegado ni evaluación obsoleta, y no intercepta `Ctrl+V` cuando hay un modal/input de texto enfocado. | Pytest + Vitest + Playwright E2E | Test de `UploadImage` + E2E con respuesta mockeada y real. |
| **AC-06** | **Inicialización de Stockfish** | Crítica | El backend descubre Stockfish (`STOCKFISH_PATH`, `app/bin/`, `shutil.which`, rutas comunes), gestiona el motor de forma segura (lock/concurrencia y timeout) y reporta nombre real y disponibilidad en `GET /api/engine`. | Pytest (unit + integration) | Tests de `stockfish_engine` y `/api/engine` (disponible y ausente). |
| **AC-07** | **Análisis de posiciones** | Crítica | Stockfish analiza la posición preservando castling, en passant y turno reales del FEN (sin corromper historial), respeta profundidad acotada (`1..24`) y muestra evaluación exacta (`+cp`, `-cp`, `M+n` White, `M-n` Black) y `EvalBar` sincronizada. | Pytest + Vitest + E2E | Tests unitarios + captura de mate para blancas y negras. |
| **AC-08** | **Sugerencia de mejores jugadas** | Alta | Muestra hasta 3 líneas Multi-PV con mejor jugada UCI/SAN, flecha geométricamente correcta (curva solo para caballos, recta para diagonales/ortogonales) y sin cubrir el tablero en móvil/escritorio. | Vitest + Playwright E2E + MCP | Test de geometría de flechas + screenshot desktop/móvil. |
| **AC-09** | **Modo Stockfish** | Crítica | Funciona 100% offline/local sin ninguna API key ni proveedor IA configurado. | Playwright E2E + MCP | Flujo completo sin credenciales IA. |
| **AC-10** | **Modo IA** | Alta | Permite conversar con el proveedor IA seleccionado enviando el contexto de la posición actual (FEN, turno, historial reciente) sin requerir análisis previo de Stockfish. | Vitest + Playwright E2E (contrato mockeado) | Test de payload de contrato + flujo E2E en modo IA. |
| **AC-11** | **Modo Híbrido** | Crítica | Ejecuta/consume datos objetivos de Stockfish (FEN, turno, evaluación, mejores jugadas, variantes PV) y los inyecta en el prompt del LLM para explicar alternativas y responder preguntas del usuario. | Vitest + Pytest + Playwright E2E | Test verificando inyección de contexto Stockfish en el request al LLM. |
| **AC-12** | **Configuración BYOK** | Crítica | Las API keys viven solo en memoria de sesión por defecto; la persistencia en `localStorage` requiere consentimiento explícito con advertencia de seguridad; ninguna clave aparece en logs, capturas, commits ni mensajes de error. | Vitest + Pytest + Playwright E2E | Tests de almacenamiento/consentimiento + sanitización de errores/logs. |
| **AC-13** | **Descubrimiento dinámico de modelos** | Crítica | El usuario selecciona proveedor, ingresa API key (y Base URL si aplica) y pulsa "Fetch Models"; se consulta el endpoint real del proveedor, se filtran modelos aptos para chat, se cachea en sesión y se ofrece entrada manual de ID como alternativa. | Vitest + Pytest + Playwright E2E (contratos mockeados) | Tests por cada adaptador de proveedor + UI de selección/fallback manual. |
| **AC-14** | **Streaming de respuestas** | Alta | Las respuestas de IA se muestran progresivamente por chunks (SSE / `ReadableStream`) con indicador visual de streaming activo y botón de detener. | Vitest + Playwright E2E (SSE mockeado) | Test de chunks incrementales y renderizado progresivo. |
| **AC-15** | **Chat contextualizado** | Alta | Mantiene historial de conversación asociado a la partida/posición, permite preguntas de seguimiento, limpia/reinicia contexto al cambiar radicalmente o a petición del usuario, y muestra la posición de referencia. | Vitest + Playwright E2E | Tests de flujo multi-turno en chat contextual. |
| **AC-16** | **Validación de jugadas propuestas por IA** | Crítica | Un validador determinista (`chess.js`) analiza las jugadas (SAN/UCI) recomendadas por la IA contra el FEN actual: distingue jugadas legales de ilegales y alerta visualmente al usuario si la IA sugiere una jugada ilegal, impidiendo que se presente como recomendación válida. | Vitest (unit) + Playwright E2E | Tests con respuestas IA conteniendo jugadas legales e ilegales. |
| **AC-17** | **Cancelación de solicitudes** | Crítica | Tanto el análisis de Stockfish como el streaming de IA pueden cancelarse explícitamente (botón Stop/Cancel) o implícitamente al cambiar posición/profundidad usando `AbortController`, liberando el estado de carga inmediatamente. | Vitest + Playwright E2E | Tests de cancelación en vuelo (Stockfish y streaming). |
| **AC-18** | **Prevención de respuestas obsoletas** | Crítica | Mediante `requestId` monotónico y verificación antes de aplicar estado, respuestas fuera de orden o de posiciones anteriores **nunca** sobrescriben el análisis ni el chat de la posición actual. | Vitest (tests de concurrencia) + Playwright E2E | Tests deterministas con promesas diferidas fuera de orden. |
| **AC-19** | **Manejo de errores** | Alta | Estados claros y accionables para: motor no disponible, posición inválida, API key ausente/inválida (401/403), rate limit (429), timeout/red caída, modelo no disponible, sin exponer stack traces ni secretos. | Pytest + Vitest + Playwright E2E | Tests de normalización de errores + capturas de estados de error. |
| **AC-20** | **Responsive y accesibilidad** | Alta | Interfaz centrada en el tablero (paleta clara `#F8FAFC` / `#EDF2F7` + acento), operable en escritorio (`1440px`), tablet (`768px`) y móvil (`390px`) sin solapamientos; casillas y modales con roles ARIA, foco y soporte de teclado (`Escape`, `Enter`). | Playwright E2E + Playwright MCP | Capturas desktop/tablet/móvil + verificación de roles ARIA/teclado. |

---

## 3. Arquitectura Objetivo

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

### Decisiones Arquitectónicas Clave
1. **Separación de responsabilidades:** Se extrae toda la lógica de negocio fuera de `App.jsx` hacia hooks y servicios puros (`src/hooks/`, `src/services/`, `src/lib/`).
2. **Backend Proxy Stateless para IA (CORS-safe):**
   - **Problema real de CORS:** En navegadores, **OpenAI**, **Anthropic** (requiere header `anthropic-dangerous-direct-browser-access: true` y sigue bloqueado en muchos entornos), **Groq** y endpoints **Custom/Ollama** remotos aplican restricciones CORS estrictas.
   - **Solución:** Aprovechando que `chessAI` ya tiene backend FastAPI, el backend expone dos endpoints stateless (`/api/ai/models` y `/api/ai/chat/stream`) con adaptadores independientes por proveedor (`app/ai/providers/`). La API key viaja en cabecera/body HTTPS/localhost únicamente durante la solicitud, **nunca se guarda en disco/RAM global ni se escribe en logs**, y cualquier error upstream se sanitiza antes de volver al cliente.
   - **Transparencia:** Si alguien despliega solo el frontend sin backend, los adaptadores documentan la limitación CORS; con el backend local/Docker, todos los proveedores funcionan sin errores CORS.
3. **Motor Stockfish estable y seguro:**
   - Se elimina la mutación de `move_history_uci` con jugadas sugeridas y la sobreescritura de castling/en passant en `StockfishService`.
   - `StockfishEngine` añade búsqueda en `PATH` (`shutil.which`), límite de profundidad validado (`1 <= depth <= 24`), timeout configurable, lock para evitar contención descontrolada y `STATUS_OPPOSITE_CHECK` en `UNRECOVERABLE_MASK`.
   - Se eliminan los restos muertos (`GeminiVisionDetector` roto y variables sin uso).

---

## 4. Proveedores de IA y Descubrimiento Dinámico de Modelos

| Proveedor | Endpoint Modelos (`GET`) | Endpoint Chat (`POST`) | Autenticación | Streaming | Filtrado Chat | Notas CORS (Directo vs Proxy Backend) |
|---|---|---|---|---|---|---|
| **OpenAI** | `https://api.openai.com/v1/models` | `/v1/chat/completions` | `Authorization: Bearer <key>` | SSE (`stream: true`) | Excluir `embedding`, `whisper`, `tts`, `dall-e`, `moderation`, `omni-moderation`, `babbage`, `davinci` | Bloqueado en browser -> **via Proxy Backend** |
| **OpenAI-Compatible / Custom** | `<baseUrl>/models` | `<baseUrl>/chat/completions` | `Authorization: Bearer <key>` (opcional) | SSE (`stream: true`) | Mismo filtro heurístico + fallback manual | Variable -> **via Proxy Backend** |
| **Groq** | `https://api.groq.com/openai/v1/models` | `/openai/v1/chat/completions` | `Authorization: Bearer <key>` | SSE (`stream: true`) | Excluir `whisper`, `guard`, `playai-tts` | Restringido -> **via Proxy Backend** |
| **OpenRouter** | `https://openrouter.ai/api/v1/models` | `/api/v1/chat/completions` | `Authorization: Bearer <key>` | SSE (`stream: true`) | Usar metadatos `architecture.modality` (texto) | Permite CORS -> **unificado via Proxy Backend** |
| **Ollama (Local)** | `<baseUrl>/api/tags` (default `http://localhost:11434`) | `<baseUrl>/api/chat` | Ninguna (opcional Bearer) | NDJSON stream -> normalizado a SSE | Excluir modelos con `embed` en nombre | Requiere `OLLAMA_ORIGINS` en browser -> **via Proxy Backend** |
| **Anthropic** | `https://api.anthropic.com/v1/models` | `https://api.anthropic.com/v1/messages` | `x-api-key: <key>` + `anthropic-version: 2023-06-01` | SSE (`stream: true`, `content_block_delta`) | Todos los modelos `type: "model"` (Claude) | Requiere header especial en browser -> **via Proxy Backend** |
| **Google Gemini** | `https://generativelanguage.googleapis.com/v1beta/models` | `/v1beta/models/{model}:streamGenerateContent?alt=sse` | `x-goog-api-key: <key>` | SSE (`alt=sse`) | Filtrar `supportedGenerationMethods` incluya `generateContent` | Permite CORS -> **unificado via Proxy Backend** |

**Reglas de descubrimiento dinámico:**
- Ningún proveedor depende de una lista estática como fuente principal.
- Los modelos descubiertos se cachean en memoria de sesión (por clave `provider + baseUrl + keyHash`) con botón **Refresh** y un campo **Manual Model ID** como fallback si el endpoint `/models` no está disponible en un servidor custom.

---

## 5. Estrategia de Concurrencia y Consistencia

1. **Canales independientes:** Un `AbortController` + `requestId` para análisis de Stockfish y otro independiente para chat/streaming IA.
2. **Protocolo anti-obsolescencia:**
   ```js
   const reqId = ++latestRequestIdRef.current;
   abortControllerRef.current?.abort();
   const controller = new AbortController();
   abortControllerRef.current = controller;
   // ... await fetch(..., { signal: controller.signal })
   if (reqId !== latestRequestIdRef.current) return; // Descarta respuesta obsoleta
   ```
3. **Limpieza segura en `finally`:** Solo ejecuta `setIsLoading(false)` y `abortControllerRef.current = null` si `reqId === latestRequestIdRef.current`.
4. **Cambio rápido de FEN:** Al cambiar el tablero o importar FEN, se aborta el análisis Stockfish anterior inmediatamente y, si hay un stream de chat en curso vinculado a la posición previa, se ofrece/cancela o se etiqueta claramente con el FEN al que pertenece.

---

## 6. Seguridad BYOK

- **Almacenamiento por defecto:** Solo en estado React en memoria (se borra al recargar/cerrar pestaña).
- **Persistencia opcional:** Checkbox desmarcado por defecto *"Remember API key in this browser (localStorage)"* acompañado de advertencia explícita sobre riesgos de almacenamiento local (XSS/acceso físico). Botón *"Clear saved key"* visible cuando esté activo.
- **Redacción de secretos:** Helper `sanitizeErrorMessage(msg, secret?)` en frontend y backend que reemplaza cualquier aparición de API keys (`sk-...`, `gsk_...`, `AIza...`, `sk-ant-...`, o el valor exacto de la key actual) por `[REDACTED]` antes de renderizar o loguear.
- **Zero-logging en backend:** El proxy IA nunca loguea cabeceras `Authorization`, `x-api-key`, `x-goog-api-key` ni campos `api_key`.
- **SSRF / Custom Base URL:** Validar esquema `http://` o `https://` en `base_url` del proxy y rechazar esquemas inválidos (`file://`, `ftp://`, etc.).

---

## 7. Rediseño UI/UX y Estandarización del Proyecto

- **Branding oficial:** El nombre de la aplicación y título de la página pasa a ser **`ChessAI`** (reemplazando `Chess Vision Fast` en `index.html`, header, títulos, FastAPI app title y `README.md`).
- **Gestor de paquetes bloqueado a Bun (`bun` 1.3.x):**
  - Se migra `chess-vision-fast/frontend` de `npm` a **`bun`** (`bun.lock` en lugar de `package-lock.json`).
  - Se bloquea el uso exclusivo de Bun para futuras clonaciones/instalaciones mediante:
    - `"packageManager": "bun@1.3.5"` en `package.json`.
    - Script `preinstall` que verifica `npm_execpath` y aborta con error claro si se intenta instalar con `npm`, `yarn` o `pnpm`.
    - Actualización de `Dockerfile`, `run_frontend.py`, GitHub Actions (`oven-sh/setup-bun`) y `README.md` para usar `bun install --frozen-lockfile` y `bun run ...`.
- **Paleta clara y limpia:** Fondo principal `#F8FAFC`, superficies secundarias `#EDF2F7`, tarjetas `#FFFFFF` con bordes `#E2E8F0`, texto principal `#0F172A`, secundario `#475569`, acento principal índigo/esmeralda (`#2563EB` / `#059669` con contraste WCAG AA).
- **Jerarquía principal:**
  1. **Tablero interactivo + EvalBar** (protagonista central, sin badges solapando casillas, `EvalBar` emparejada a la altura del tablero).
  2. **Barra de posición FEN + botón Import FEN/PGN + Upload OCR** (limpia y accesible, sin ocupar media pantalla).
  3. **Selector de modo prominente:** `Stockfish` | `AI` | `Hybrid`.
  4. **Panel de análisis (Multi-PV + historial clickable)** y **Chat contextualizado** con streaming y badges de validación de jugadas.
- **Drawer de Configuración Avanzada:** Proveedor, API Key (BYOK + consentimiento), Base URL, Descubrimiento de modelos + input manual, Profundidad Stockfish (`8..22`), Temperatura IA (`0.0..1.0`).
