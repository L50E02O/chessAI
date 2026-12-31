function resolveTurnCode(fen, turn) {
  if (turn === 'w' || turn === 'b') return turn
  const parts = String(fen || '').trim().split(/\s+/)
  return parts[1] === 'b' ? 'b' : 'w'
}

function formatGameStatus(gameOverInfo) {
  if (!gameOverInfo || !gameOverInfo.isGameOver) return 'ongoing'
  if (gameOverInfo.reason === 'checkmate') {
    const winner = gameOverInfo.winner === 'w' ? 'White' : 'Black'
    return `checkmate (${winner} wins)`
  }
  return gameOverInfo.reason || 'draw'
}

function normalizeStockfishContext(stockfishContext) {
  if (!stockfishContext || typeof stockfishContext !== 'object') return null

  const scoreText = stockfishContext.scoreText ?? stockfishContext.score_text ?? null
  const bestMoveSan = stockfishContext.bestMoveSan ?? stockfishContext.best_move ?? null
  const bestMoveUci = stockfishContext.bestMoveUci ?? stockfishContext.best_move_uci ?? null
  const lines = Array.isArray(stockfishContext.lines) ? stockfishContext.lines.slice(0, 3) : []

  if (!scoreText && !bestMoveSan && !bestMoveUci && lines.length === 0) {
    return null
  }

  return {
    scoreText,
    bestMoveSan,
    bestMoveUci,
    lines,
  }
}

function formatStockfishBlock(sf, lang) {
  const parts = []
  if (sf.scoreText) {
    parts.push(lang === 'es' ? `Evaluación: ${sf.scoreText}` : `Evaluation: ${sf.scoreText}`)
  }
  if (sf.bestMoveSan || sf.bestMoveUci) {
    const moveDesc =
      sf.bestMoveSan && sf.bestMoveUci && sf.bestMoveSan !== sf.bestMoveUci
        ? `${sf.bestMoveSan} (${sf.bestMoveUci})`
        : sf.bestMoveSan || sf.bestMoveUci
    parts.push(lang === 'es' ? `Mejor jugada: ${moveDesc}` : `Best move: ${moveDesc}`)
  }
  if (sf.lines.length > 0) {
    const formattedLines = sf.lines
      .map((line, idx) => {
        const rank = line.rank || idx + 1
        const move = line.move || line.san || line.uci || ''
        const cont = line.continuation || ''
        const score = line.score_text || line.scoreText || ''
        return `${rank}. ${move}${cont ? ` ${cont}` : ''}${score ? ` [${score}]` : ''}`.trim()
      })
      .join(' ; ')
    parts.push(lang === 'es' ? `Líneas PV: ${formattedLines}` : `PV lines: ${formattedLines}`)
  }
  return parts.join('\n')
}

/**
 * Build a concise, grounded chess coach payload for AI or Hybrid mode.
 *
 * - In `hybrid` mode, includes Stockfish evaluation, best move, and PV lines.
 * - In `ai` mode, `stockfishContext` is strictly `null` and never mentioned.
 * - Appends compact footer `[Board FEN: ... | Turn: ... | Mode: ... | Lang: ...]`
 *   to the latest user message.
 */
export function buildCoachPayload({
  fen = '',
  turn,
  historyMoves = [],
  gameOverInfo = null,
  mode = 'hybrid',
  stockfishContext = null,
  locale = 'en',
  userMessage = '',
} = {}) {
  const lang = locale === 'es' ? 'es' : 'en'
  const turnCode = resolveTurnCode(fen, turn)
  const turnLabel = turnCode === 'b' ? 'Black' : 'White'
  const recentMoves = Array.isArray(historyMoves) ? historyMoves.slice(-12) : []
  const gameStatus = formatGameStatus(gameOverInfo)
  const effectiveStockfish =
    mode === 'hybrid' ? normalizeStockfishContext(stockfishContext) : null

  const recentMovesLine =
    recentMoves.length > 0 ? recentMoves.join(' ') : lang === 'es' ? 'Ninguna' : 'None'

  const systemLines =
    lang === 'es'
      ? [
          'Eres un entrenador de ajedrez conciso y preciso que analiza la posición exacta del tablero (FEN).',
          'Responde siempre en español.',
          'Reglas de formato: usa de 3 a 5 viñetas breves (~80-120 palabras en total).',
          'Si el usuario solo envía un saludo breve, responde en 1 sola oración ofreciendo analizar la posición.',
          'Sugiere únicamente jugadas legales para el bando al que le toca mover.',
          `FEN actual: ${fen}`,
          `Turno: ${turnCode === 'b' ? 'Negras' : 'Blancas'}`,
          `Estado de la partida: ${gameStatus}`,
          `Últimas jugadas (SAN): ${recentMovesLine}`,
        ]
      : [
          'You are a concise, accurate chess coach analyzing the exact board position (FEN).',
          'Always respond in English.',
          'Format rules: give 3-5 concise bullet points (~80-120 words total).',
          'If the user only sends a greeting, reply briefly in 1 sentence and offer to analyze the position.',
          'Only suggest legal moves for the side to move.',
          `Current FEN: ${fen}`,
          `Side to move: ${turnLabel}`,
          `Game status: ${gameStatus}`,
          `Recent moves (SAN): ${recentMovesLine}`,
        ]

  if (mode === 'hybrid' && effectiveStockfish) {
    systemLines.push(
      lang === 'es'
        ? `Contexto del motor Stockfish:\n${formatStockfishBlock(effectiveStockfish, lang)}`
        : `Stockfish engine context:\n${formatStockfishBlock(effectiveStockfish, lang)}`
    )
  }

  const trimmedUser = String(userMessage ?? '').trim()
  const footer = `[Board FEN: ${fen} | Turn: ${turnLabel} | Mode: ${mode} | Lang: ${lang}]`
  const formattedUserMessage = trimmedUser ? `${trimmedUser}\n\n${footer}` : footer

  return {
    systemPrompt: systemLines.join('\n'),
    userMessage: formattedUserMessage,
    recentMoves,
    gameStatus,
    stockfishContext: effectiveStockfish,
    language: lang,
    fen,
    turn: turnCode,
    mode,
  }
}
