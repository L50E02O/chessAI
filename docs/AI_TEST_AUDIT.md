# AI Test Audit — ChessAI (QA / SDET Review)

> **Fecha:** 2026-12-30  
> **Alcance:** Auditoría técnica real de las pruebas existentes al inicio del proyecto y de las pruebas generadas/iteradas durante la Fase 3 y Fase 4 (Rust `cargo test`, Frontend `vitest` y E2E `Playwright`).

---

## 1. Hallazgos y Correcciones Aplicadas

| Prueba inicial | Defecto detectado | Corrección aplicada | Resultado |
|---|---|---|---|
| `backend/tests/test_fen_sanitizer.py` (estado inicial) | No incluía ningún caso negativo para `STATUS_OPPOSITE_CHECK` (rey del bando que no mueve en jaque). Esto permitió que la posición ilegal `4k3/4Q3/8/8/8/8/8/4K3 w - - 0 1` llegara a Stockfish y crasheara el motor (`AUD-01`). | Se añadió `illegal_opposite_check` al Golden Dataset (`tests/fixtures/golden_positions.json`) y se verificó tanto en `backend-rust/tests/integration_tests.rs` (`shakmaty`) como en `frontend/src/lib/golden.test.js`. | **PASS** — Rechazo determinista con `OPPOSITE_CHECK` y HTTP `422` sin invocar a Stockfish. |
| `backend-rust/tests/integration_tests.rs::fen_sanitizer_prunes_impossible_castling_and_repairs_backrank_pawn` | Dato de prueba inválido generado por IA: `"4P1k1/8/8/8/8/8/8/4K3 w - - 0 1"` reparaba el peón `e8` a Dama blanca en `e8`, dando jaque inmediato al rey negro en `g8` con turno de blancas (`OPPOSITE_CHECK`), haciendo fallar la aserción. | Se reemplazó por un FEN legal tras reparación (`"4P3/6k1/8/8/8/8/8/4K3 w - - 0 1"`, rey negro en `g7`) que mantiene intacta la regla estricta de `OPPOSITE_CHECK`. | **PASS** — Test pasa sin debilitar el validador. |
| `frontend/src/App.test.jsx` (estado inicial) | Solo tenía 3 tests superficiales con `api.js` totalmente mockeado; no probaba cambio de turno, mate negativo (`-M1 Black`), concurrencia de `AbortController`, ni errores de OCR (`AUD-03` a `AUD-06`). | Se añadió `src/hooks/concurrency.test.js` con promesas diferidas fuera de orden y 5 cambios rápidos de FEN, `src/components/ChessBoard.test.jsx` (ARIA, promoción, flecha diagonal vs caballo) y tests de mate negro en `golden.test.js` y E2E. | **PASS** — 75/75 tests unitarios/componente y 7/7 E2E deterministas. |
| `frontend/e2e/chessai.spec.js` (primera ejecución) | Selector ambiguo `getByRole('button', { name: 'Settings' })` colisionaba en strict mode con el botón `Open Settings` del estado vacío de `ContextualChat`. | Se refinó a `getByRole('button', { name: 'Settings', exact: true })` para eliminar ambigüedad y fragilidad. | **PASS** — Selector estricto y accesible sin falsos positivos. |
| `frontend/vite.config.js` + `package.json` | Vitest intentaba descubrir y ejecutar `e2e/chessai.spec.js` (suite de Playwright), y `@vitest/coverage-v8@^5.1.2` era incompatible con `vitest@2.1.9` (`BaseCoverageProvider` error). | Se excluyó `e2e/**`, `playwright-report/**` y `test-results/**` en `vite.config.js` y se alineó `@vitest/coverage-v8@2.1.9`. | **PASS** — `bun run test:coverage` ejecuta solo Vitest y genera cobertura v8 real (76.37% líneas). |
| `frontend/e2e/chessai.spec.js` (verificación anti-flakiness) | Riesgo típico de pruebas E2E generadas por IA: depender de `waitForTimeout` o de credenciales reales de proveedores externos. | Se prohibió `waitForTimeout` (0 ocurrencias verificadas), se usaron esperas por estado visible (`toBeVisible`, `toContainText`) y contratos interceptados vía `page.route` para `/api/ai/models` y SSE `/api/ai/chat/stream`. | **PASS** — 7/7 E2E estables en 11.7s sin API keys personales. |

---

## 2. Brechas de Cobertura Conocidas (Honestidad QA)

- `src/components/UploadImage.jsx` tiene baja cobertura unitaria (`3.07%` en Vitest) porque los flujos de subida de archivos/OCR se cubren principalmente en pruebas de integración/manuales; es el principal candidato para ampliar pruebas unitarias en una siguiente iteración.
- `src/index.jsx` (`0%`) es el entrypoint de montaje `ReactDOM.createRoot`.
- Las conexiones reales con APIs externas de pago (OpenAI, Anthropic, Groq, OpenRouter, Gemini) **no** se ejecutan en CI sin credenciales personales; se verifican los contratos HTTP/SSE mediante mocks deterministas en Rust y Playwright.
