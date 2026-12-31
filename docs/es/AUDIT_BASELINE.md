# Audit Baseline — chessAI (Playwright MCP Real Audit)

> 🌐 [Read in English](../AUDIT_BASELINE.md) | **Español**

> **Fecha:** 2026-12-30  
> **Herramienta utilizada:** Playwright MCP (`@playwright/mcp` v0.0.88) sobre servidores reales (`http://127.0.0.1:5173` + `http://127.0.0.1:8000`)  
> **Consola del navegador:** 0 errores JS, 0 warnings JS durante toda la exploración.  
> **Capturas de evidencia:** [`docs/screenshots/before/`](../screenshots/before/)

---

## 1. Resumen de Evidencias Capturadas

| Archivo | Escenario verificado |
|---|---|
| `docs/screenshots/before/01-desktop-initial.png` | Carga inicial en escritorio (`1440x900`). Tablero renderizado, `Ready`, sin UI de IA/modos. |
| `docs/screenshots/before/02-stockfish-analysis.png` | Análisis real con Stockfish 19 sobre posición inicial (`d4 +0.28`, 3 líneas Multi-PV). |
| `docs/screenshots/before/03-fen-invalid.png` | Importación de FEN corrupto (`not-a-valid-fen`) mostrando alerta dentro de `ImportModal`. |
| `docs/screenshots/before/04-illegal-fen-stockfish-crash.png` | Importación de posición ilegal (`4k3/4Q3/8/8/8/8/8/4K3 w - - 0 1`) -> Stockfish crashea (`engine event loop dead`). |
| `docs/screenshots/before/05-black-mate-label-bug.png` | Mate en 1 para Negras (`Rd1#`) etiquetado erróneamente como `M-1 White`. |
| `docs/screenshots/before/06-ocr-upload-failure-stale-state.png` | Subida de `examples/board.jpg` -> fallo de confianza `0.00`, estado pegado en `Analyzing image...` y evaluación obsoleta visible. |
| `docs/screenshots/before/07-mobile-view.png` | Vista móvil (`390x844`): badge `Best Move` solapa el tablero y `EvalBar` tiene altura desalineada. |
| `docs/screenshots/before/08-tablet-view.png` | Vista tablet (`768x1024`): layout apilado con `Upload Image` siempre visible. |

---

## 2. Matriz de Hallazgos (Errores Confirmados)

| ID | Funcionalidad | Problema | Severidad | Pasos para reproducir | Resultado esperado | Resultado real |
|---|---|---|---|---|---|---|
| **AUD-01** | Validación FEN + Stockfish | Posición ilegal con rey rival en jaque (`STATUS_OPPOSITE_CHECK`) atraviesa frontend y backend y provoca crash de Stockfish con error técnico crudo en UI. | **Crítica** | 1. Abrir `Import FEN / PGN`. 2. Pegar `4k3/4Q3/8/8/8/8/8/4K3 w - - 0 1`. 3. Clic en `Load Position`. | Validación rechaza la posición ilegal con mensaje amigable antes de invocar a Stockfish. | Se acepta el FEN, `POST /api/best_move` devuelve HTTP `200` con `"Error in analysis: engine event loop dead"`, y se muestra en header y banner rojo. |
| **AUD-02** | Modos de análisis / IA / BYOK / Chat | Funcionalidad completa de proveedores IA, descubrimiento dinámico de modelos, streaming, chat contextualizado, modo Híbrido y seguridad BYOK no existe en el repositorio. | **Crítica** | Inspeccionar pantalla principal (`01-desktop-initial.png`) y código fuente (`App.jsx`, `backend/app/`). | Selector de modo (`Stockfish` / `IA` / `Híbrido`), configuración BYOK y chat contextualizado. | Solo existe análisis Stockfish y OCR; no hay ninguna integración IA ni chat. |
| **AUD-03** | Concurrencia / `AbortController` | Race condition al cancelar peticiones: una petición abortada ejecuta `finally` y `catch`, borrando `isLoading`, anulando `abortControllerRef.current` y sobreescribiendo el estado con `'Analysis cancelled'` mientras la nueva petición sigue en curso. | **Alta** | Lanzar análisis (ej. depth 20) e inmediatamente cambiar posición o depth en `App.jsx:90-149` / `UploadImage.jsx:15-42`. | La petición anterior se descarta limpiamente sin afectar el estado ni el spinner de la petición activa. | El spinner desaparece prematuramente, el nuevo `AbortController` se pierde y el estado muestra `'Analysis cancelled'`. |
| **AUD-04** | Estado tras fallo OCR | Al fallar la detección OCR de una imagen (`examples/board.jpg`), el header queda pegado en `"Analyzing image with Stockfish..."`, se reemplaza el tablero por `<img>` y se mantienen `EvalBar` y `Live Evaluation` de la posición anterior. | **Alta** | 1. Ir a `Upload / Screenshot OCR`. 2. Subir `chess-vision-fast/examples/board.jpg`. | Estado pasa a error claro, se mantiene/restaura el tablero y no se mezclan resultados de posiciones previas. | Header queda en `"Analyzing image with Stockfish..."`, banner rojo indica `Low detection confidence (0.00)` y siguen visibles `-M1` y `1. Rd1#`. |
| **AUD-05** | Selector `Turn` + Tablero | Cambiar turno en la barra superior (`White`/`Black`) actualiza `fen` y `turn` pero no llama a `chessGame.load(newFen)`, desincronizando la instancia interna de `chess.js`. | **Alta** | 1. En posición inicial, pulsar `Black` en `Turn`. 2. Intentar mover una pieza negra en el tablero. | El tablero permite mover piezas negras según el nuevo turno. | `chessGame` sigue esperando blancas y rechaza silenciosamente los movimientos negros. |
| **AUD-06** | Etiqueta de evaluación (Mate) | Mate forzado para Negras se muestra como `M-1 White` en el badge del tablero y en `Live Evaluation`. | **Alta** | Importar `3r2k1/5ppp/8/8/8/8/5PPP/6K1 b - - 0 1` y observar evaluación. | Mostrar `-M1 Black` (o `M1 Black`) indicando ventaja decisiva de Negras. | Muestra `Best Move: Rd1# (M-1 White)` y `M-1 White` en `Live Evaluation` (`App.jsx:115-117` evalúa `score.cp ?? 0 >= 0`). |
| **AUD-07** | Selector `OCR Dir` | El control `OCR Dir` (`Auto`/`Front`/`Back`) se ignora por completo al subir imagen; siempre se envía `orientation=front` (o `back` según `flipped`). | **Alta** | Dejar `OCR Dir` en `Auto`, subir `examples/board.jpg` e inspeccionar red. | Enviar `orientation=auto` en `POST /api/detect_and_move`. | Red confirma `POST /api/detect_and_move?orientation=front&turn=b&depth=15`. |
| **AUD-08** | Backend Stockfish + Contexto | `StockfishService.analyze_position` sobreescribe castling/en passant del FEN, inserta jugadas *recomendadas* (no jugadas reales) en `move_history_uci` y lanza un subproceso nuevo de Stockfish en cada petición sin lock ni timeout. | **Alta** | Revisar `app/services/stockfish_service.py:88-107` y `app/stockfish_engine.py:123-174`. | Preservar FEN válido, aislar historial por sesión, reutilizar/proteger motor con timeout y cancelación. | Historial global mutado con sugerencias, posible inyección de en passant ilegal y riesgo de DoS por múltiples procesos Stockfish simultáneos. |
| **AUD-09** | Seguridad Backend (CORS y errores) | `CORSMiddleware` hardcodea `allow_origins=["*"]` con `allow_credentials=True`; rutas devuelven HTTP `200` en errores con `str(e)` crudo. | **Alta** | Inspeccionar `app/main.py:12-18`, `app/api/routes.py` y petición #26/#28 en red. | Respetar `ALLOWED_ORIGINS` sin `*` + credenciales; retornar códigos HTTP 4xx/5xx apropiados y mensajes sanitizados. | Todos los errores de negocio/motor retornan HTTP `200 OK` con detalles internos. |
| **AUD-10** | Sanitización FEN en Frontend | FEN incompleto (`rnbqkbnr/pppppppp/8/8/4P3/8/PPPP1PPP/RNBQKBNR`) es rechazado con doble prefijo `"Invalid FEN: Invalid FEN: must contain six space-delimited fields"`. | **Media** | Pegar FEN de solo piezas en `Import FEN / PGN` y pulsar `Load Position`. | Normalizar/sanitizar FEN incompleto automáticamente (o dar error claro sin texto duplicado). | Rechaza con error duplicado aunque el backend sí soporta normalización de FEN incompleto. |
| **AUD-11** | Accesibilidad (A11y) | Las 64 casillas del tablero y el botón de copiar FEN son `<div>` sin `role="button"`, `tabIndex` ni `aria-label`; modales sin `role="dialog"`, `aria-modal`, ni cierre con `Escape`; `select-none` global impide copiar texto; `lang="es"` con UI en inglés. | **Media** | Inspeccionar árbol de accesibilidad (`r1`, `r3`) y navegar por teclado. | Controles interactivos operables por teclado, etiquetas ARIA claras y modales accesibles. | Snapshot confirma 64 `generic [cursor=pointer]` sin etiquetas y modal como `generic`. |
| **AUD-12** | UI / Responsive (Móvil) | En `390x844`, el badge flotante `Best Move` tapa la fila superior del tablero (incluyendo piezas) y `EvalBar` (`h-[380px]`) desborda verticalmente respecto al tablero. | **Media** | Redimensionar a `390x844` tras un análisis (`07-mobile-view.png`). | Badge fuera del área de piezas y `EvalBar` igualada a la altura real del tablero. | Badge cubre casillas `d8-g8` y `EvalBar` es más alta que el tablero. |
| **AUD-13** | Pestañas y navegación | Cambiar a la pestaña `Upload / Screenshot OCR` solo oculta el tablero; `Upload Image` ya es visible permanentemente en la pestaña `Interactive Board`. | **Media** | Alternar entre `Interactive Board` y `Upload / Screenshot OCR`. | Cada pestaña/vista muestra su contenido dedicado sin duplicación visual. | `UploadImage` se renderiza fuera del condicional de `activeTab`. |
| **AUD-14** | Estado obsoleto de `ImportModal` | Al reabrir `Import FEN / PGN`, conserva el texto y error de la sesión anterior. | **Baja** | Importar un FEN, volver a abrir `Import FEN / PGN`. | Modal se abre limpio (o con opción explícita de limpiar). | Mantiene `4k3/4Q3/8/8/8/8/8/4K3 w - - 0 1` precargado. |
| **AUD-15** | Telemetría hardcodeada | La barra superior muestra `Threads: 4` y `Hash: 256MB` estáticos que no corresponden a configuración real de Stockfish. | **Baja** | Revisar `App.jsx:453-456` y `stockfish_engine.py`. | Mostrar telemetría real del motor o eliminar valores falsos. | Valores estáticos hardcodeados en JSX. |
| **AUD-16** | Flechas diagonales y overlay | En `ChessBoard.jsx:90`, movimientos diagonales de alfil/dama (≥2 casillas) cumplen la condición de caballo y se dibujan curvos; en backend `overlay.py:20-25`, jugadas sin captura no dibujan flecha. | **Baja** | Analizar posición cuya mejor jugada sea diagonal de ≥2 casillas o usar overlay en jugada sin captura. | Flecha recta para movimientos lineales/diagonales y curva solo para caballos. | Condición geométrica incorrecta curva diagonales; `overlay.py` omite destino vacío. |

---

## 3. Distinción: Confirmados vs Sospechas vs No Verificables

- **Confirmados (evidencia directa en navegador + código):** `AUD-01` a `AUD-16`.
- **Sospechas (pendientes de prueba específica en Fase 3):**
  - Comportamiento de `UploadImage` pegando imágenes con `Ctrl+V` mientras `ImportModal` está abierto (el listener global `document.addEventListener('paste')` interceptaría el pegado).
  - Pérdida de historial al exportar PGN después de usar botones `<` / `>` (`goToMove` ejecuta `chessGame.load(targetFen)`).
- **No verificables en estado actual:**
  - Conectividad real con proveedores de IA (OpenAI, Groq, OpenRouter, Ollama, Anthropic, Gemini) y streaming, dado que **no están implementados** todavía en el código base.
  - Pipeline CI/CD en GitHub Actions, dado que **no existe** `.github/workflows/`.
