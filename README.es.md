# ChessAI — Análisis Local con Stockfish y Entrenador IA Multiproveedor

> 🌐 [Read in English](README.md) | **Español**

[![ChessAI CI](https://github.com/L50E02O/chessAI/actions/workflows/ci.yml/badge.svg)](https://github.com/L50E02O/chessAI/actions/workflows/ci.yml)

**ChessAI** es una aplicación full-stack de análisis y entrenamiento de ajedrez construida con un **backend en Rust puro (Axum + Tokio + shakmaty + Stockfish UCI)** y un **frontend en React 18 + Vite + Tailwind CSS** gestionado exclusivamente con **Bun**. Combina evaluación local determinista Multi-PV con Stockfish, temas Claro/Oscuro, internacionalización Inglés/Español, reglas estrictas de fin de partida/tablas y coaching con IA desacoplado bajo el modelo Bring-Your-Own-Key (BYOK), descubrimiento dinámico de modelos, streaming SSE y validación de jugadas legales.

> **Aviso de Juego Limpio (Fair Play):** ChessAI está diseñada estrictamente como herramienta de análisis y estudio para posiciones offline, PGNs de partidas finalizadas y estudio táctico. La lectura automática en vivo de partidas en curso en plataformas online queda fuera de alcance y va en contra de las políticas de juego limpio.

---

## Funcionalidades

- **Tablero Interactivo y Accesible:** Click-to-move con resaltado de casillas legales, cambio fluido de selección de piezas, selector de promoción de peón (D/T/A/C), selector independiente de orientación (`Automática` / `Blancas abajo` / `Negras abajo`) y soporte completo de accesibilidad ARIA/teclado (`role="grid"`, 64 botones etiquetados).
- **Importación FEN y PGN con Sanitización Estricta y Reglas de Tablas:** Normaliza FENs incompletos con advertencias, rechaza estrictamente posiciones corruptas o ilegales (`OPPOSITE_CHECK`, reyes faltantes o duplicados) y aplica las reglas de fin de partida (**Jaque mate**, **Tablas — Rey ahogado**, **Material insuficiente** incluyendo alfiles del mismo color, **Triple repetición** y **Regla de los 50 movimientos**) bloqueando el tablero, deteniendo Stockfish y mostrando banners traducidos.
- **Análisis Local con Stockfish (Multi-PV) + Controles Unificados:** Proceso UCI persistente gestionado de forma segura en Rust con `tokio::sync::Mutex`, cancelación mediante `POST /api/stop`, control de profundidad (`8..22`), toggle persistido de `Análisis automático`, botón unificado con estado `Analizar` / `Detener` y configuración persistida de **Mostrar mejor jugada** (`Ambos lados`, `Solo blancas`, `Solo negras`, `Desactivado`).
- **Modo Claro y Oscuro + i18n (`EN` / `ES`):** Temas Claro (`#F8FAFC` / `#EDF2F7`) y Oscuro (`#0F172A` / `#1E293B`) persistidos en `localStorage` con respaldo en `prefers-color-scheme`, más cambio instantáneo de idioma en toda la interfaz y en las respuestas del entrenador IA.
- **Tres Modos de Análisis:**
  - **Stockfish:** Análisis 100% local/offline sin requerir claves API.
  - **IA:** Chat contextualizado basado en el `FEN` actual, turno, historial SAN y estado de partida (excluyendo estrictamente datos de Stockfish y deteniendo/ocultando overlays del motor).
  - **Híbrido:** Combina la evaluación objetiva Multi-PV de Stockfish con explicaciones concisas del LLM (3–5 viñetas).
- **IA Multiproveedor Desacoplada (7 Proveedores) y Limpieza de Errores:** OpenAI, OpenAI-Compatible (Base URL personalizada), Groq, OpenRouter, Ollama (Local), Anthropic (Claude) y Google Gemini — unificados a través de un proxy stateless en Rust (`/api/ai/models`, `/api/ai/chat/stream`). El helper `parseProviderError` mapea `401`, `400` (`toolcall`), `402`, `429`, `404` y `5xx` a mensajes cortos traducidos sin exponer JSON crudo, variables de entorno, `user_id` ni burbujas vacías del asistente.
- **Descubrimiento Dinámico de Modelos y Filtrado de Compatibilidad:** Consulta el endpoint real de modelos de cada proveedor, excluye modelos incompatibles o solo de *tool calling* (como `scaledown/toolcall:free`), cachea resultados en sesión y permite ingresar un ID de modelo manual.
- **Streaming y Seguridad de Concurrencia:** Streaming SSE incremental con botón Detener, invalidación síncrona del análisis al cambiar posición y doble guarda `requestId` + `FEN` para descartar respuestas obsoletas.
- **Guardia de Jugadas Ilegales:** Valida de forma determinista las jugadas SAN/UCI sugeridas por la IA contra `chess.js` y alerta visualmente al usuario si la IA propone una jugada ilegal.

---

## Stack Tecnológico

| Capa | Tecnologías |
|---|---|
| **Backend (Rust)** | Rust (`edition 2021`), Axum 0.8, Tokio, `shakmaty 0.27`, `reqwest 0.12`, `image 0.25`, `tower-http`, Stockfish UCI |
| **Frontend** | React 18, Vite 5, Tailwind CSS 3, `chess.js 1.4`, **Bun 1.3.5** (gestor de paquetes bloqueado) |
| **QA y Automatización** | Rust `cargo test`, Vitest + Testing Library + cobertura v8, Playwright E2E, Playwright MCP, ESLint |
| **CI/CD** | GitHub Actions (`.github/workflows/ci.yml`) |

---

## Arquitectura

```mermaid
flowchart LR
    subgraph Frontend["Frontend — ChessAI (React 18 + Bun :5173)"]
        UI["AppShell + ChessBoard + EvalBar + ContextualChat + SettingsDrawer"]
        Hooks["useChessGame · useStockfishAnalysis · useAiChat · useProviderConfig · useTheme"]
        Guards["moveValidator.js · byokStorage.js · providerError.js · modelFilter.js · aiClient.js"]
        UI --> Hooks --> Guards
    end

    subgraph Backend["Backend — Rust Puro (Axum + Tokio :8000)"]
        Router["Axum Router (CORS Estricto + Límites de Carga)"]
        Fen["fen_sanitizer.rs (shakmaty + OPPOSITE_CHECK)"]
        SF["stockfish.rs (UCI Persistente + Mutex + Stop + Timeout)"]
        AI["ai/providers.rs (7 Proveedores · Proxy Stateless · Redacción de Secretos)"]
        Router --> Fen
        Router --> SF
        Router --> AI
    end

    Guards -- "REST + SSE + AbortSignal" --> Router
```

---

## Instalación y Ejecución

### Requisitos Previos
- **Rust** (`rustup` / `cargo` 1.80+)
- **Bun** (`1.3.5` — obligatorio y bloqueado mediante `scripts/enforce-bun.mjs`; `npm`, `yarn` y `pnpm` son rechazados)
- Binario de **Stockfish** (disponible en `PATH`, vía `STOCKFISH_PATH` o en `chessAI/backend/bin/stockfish.exe`)

### 1. Backend (Rust)
```bash
cd chessAI/backend
cp .env.example .env
cargo run
```
El backend corre en `http://localhost:8000` (`GET /health` verifica el estado).

### 2. Frontend (Bun — Bloqueado)
```bash
cd chessAI/frontend
bun install --frozen-lockfile
bun run dev
```
El frontend corre en `http://localhost:5173`.

> Intentar ejecutar `npm install`, `yarn` o `pnpm install` abortará con un mensaje indicando que se debe utilizar `bun install`.

---

## Configuración y Seguridad BYOK

### Variables de Entorno del Backend (`chessAI/backend/.env.example`)
- `PORT=8000`
- `STOCKFISH_PATH=` (opcional; autodetecta `bin/stockfish.exe` o `PATH`)
- `STOCKFISH_DEPTH=15` (acotado `1..=24`)
- `STOCKFISH_TIMEOUT_SECS=20`
- `ALLOWED_ORIGINS=http://localhost:5173,http://127.0.0.1:5173`
- `MAX_UPLOAD_SIZE=5242880`
- `PIECES_DIR=assets/pieces`

### Modelo de Seguridad BYOK
- **Memoria por defecto:** Las claves API residen únicamente en memoria de sesión de React y se borran al recargar la página.
- **Persistencia opcional (opt-in):** Guardar una clave en `localStorage` (`chessai:byok:v1`) requiere marcar explícitamente la casilla de consentimiento con advertencia de seguridad visible y puede borrarse en cualquier momento.
- **Cero claves en logs y redacción de errores:** Ni frontend ni backend escriben claves en logs; `sanitizeErrorMessage` / `sanitize_error` reemplazan tokens (`sk-...`, `gsk_...`, `AIza...`, `sk-ant-...` y la clave exacta) por `[REDACTED]`.
- **Arquitectura CORS:** Dado que OpenAI, Anthropic, Groq y Ollama local aplican restricciones CORS en navegador, las peticiones se enrutan a través del proxy stateless en Rust (`/api/ai/models`, `/api/ai/chat/stream`), que valida esquemas `http://`/`https://` y nunca persiste claves.

---

## Ejecución de Pruebas

### Backend (Rust — Unitarias, Golden Dataset e Integración)
```bash
cd chessAI/backend
cargo test -- --nocapture
```

### Frontend (Bun — Lint, Unitarias, Golden Dataset, Concurrencia, Cobertura y E2E)
```bash
cd chessAI/frontend
bun run lint
bun run test:coverage
bun run build
bun run test:e2e
```

---

## CI/CD

GitHub Actions ([`.github/workflows/ci.yml`](.github/workflows/ci.yml)) ejecuta dos jobs en cada push y pull request sin utilizar API keys personales:
1. **`backend-rust`:** instala `stockfish`, ejecuta `cargo fmt --check`, `cargo clippy --all-targets -- -D warnings` y `cargo test`.
2. **`frontend-bun`:** configura Bun `1.3.5`, ejecuta `bun install --frozen-lockfile`, `bun run lint`, `bun run test:coverage`, `bun run build`, instala Chromium de Playwright, ejecuta `bun run test:e2e` y sube el reporte HTML de Playwright y la cobertura como artefactos.

---

## Comparación Visual Antes y Después (Auditorías con Playwright MCP)

| Vista | Captura |
|---|---|
| **Antes (Línea base Escritorio)** | `docs/screenshots/before/01-desktop-initial.png` |
| **Antes (Línea base Móvil)** | `docs/screenshots/before/07-mobile-view.png` |
| **Después — Modo Claro (EN)** | `docs/screenshots/after/07-light-en.png` |
| **Después — Modo Oscuro (ES)** | `docs/screenshots/after/08-dark-es.png` |
| **Después — Banner de Tablas por Rey Ahogado (ES)** | `docs/screenshots/after/09-stalemate-es.png` |
| **Después — Vista Móvil Modo Oscuro (ES)** | `docs/screenshots/after/10-mobile-dark-es.png` |

---

## Documentación Técnica y QA (Español)

- [Descubrimiento Técnico (Fase 0)](docs/es/TECHNICAL_DISCOVERY.md)
- [Línea Base de Auditoría Playwright MCP (Fase 1)](docs/es/AUDIT_BASELINE.md)
- [Especificación Funcional y Técnica (Fase 2)](docs/es/SPEC.md)
- [Plan de Pruebas y Golden Dataset (Fase 2)](docs/es/TEST_PLAN.md)
- [Auditoría de Pruebas IA (Fase 4)](docs/es/AI_TEST_AUDIT.md)
- [Golden Dataset Fixture](tests/fixtures/golden_positions.json)

---

## Licencia

MIT (ver [LICENSE](LICENSE)).
