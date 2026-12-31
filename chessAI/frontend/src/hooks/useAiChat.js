import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { streamAiChat } from '../services/aiClient'
import { validateAiResponseMoves } from '../lib/moveValidator'
import { buildCoachPayload } from '../lib/coachContext'
import { logProviderError, parseProviderError } from '../lib/providerError'

let nextMsgCounter = 1
function createMessageId(prefix) {
  nextMsgCounter += 1
  return `${prefix}-${Date.now()}-${nextMsgCounter}`
}

export function useAiChat(currentFen) {
  const [messagesByFen, setMessagesByFen] = useState({})
  const [mode, setMode] = useState('hybrid') // 'stockfish' | 'ai' | 'hybrid'
  const [isStreaming, setIsStreaming] = useState(false)
  const [error, setError] = useState(null)

  const abortControllerRef = useRef(null)
  const requestIdRef = useRef(0)
  const messagesByFenRef = useRef(messagesByFen)
  const modeRef = useRef(mode)
  const currentFenRef = useRef(currentFen)

  useEffect(() => {
    messagesByFenRef.current = messagesByFen
  }, [messagesByFen])

  useEffect(() => {
    modeRef.current = mode
  }, [mode])

  useEffect(() => {
    currentFenRef.current = currentFen
  }, [currentFen])

  useEffect(() => {
    return () => {
      requestIdRef.current += 1
      if (abortControllerRef.current) {
        abortControllerRef.current.abort()
        abortControllerRef.current = null
      }
    }
  }, [])

  const messages = useMemo(
    () => messagesByFen[currentFen] || [],
    [messagesByFen, currentFen]
  )

  const upsertAssistantMessage = useCallback((fenKey, assistantId, updater) => {
    setMessagesByFen((prev) => {
      const list = prev[fenKey] || []
      const exists = list.some((msg) => msg.id === assistantId)
      const nextList = exists
        ? list.map((msg) => (msg.id === assistantId ? updater(msg) : msg))
        : [...list, updater(null)]
      return { ...prev, [fenKey]: nextList }
    })
  }, [])

  const removeAssistantMessageIfEmpty = useCallback((fenKey, assistantId) => {
    setMessagesByFen((prev) => {
      const list = prev[fenKey] || []
      const nextList = list.filter(
        (msg) => !(msg.id === assistantId && !String(msg.content || '').trim())
      )
      if (nextList.length === list.length) return prev
      return { ...prev, [fenKey]: nextList }
    })
  }, [])

  const sendMessage = useCallback(
    async (
      promptText,
      {
        provider,
        apiKey = '',
        baseUrl = '',
        model = '',
        temperature = 0.3,
        fen,
        turn,
        historyMoves = [],
        gameOverInfo = null,
        stockfishContext = null,
        mode: overrideMode,
        locale = 'en',
      } = {}
    ) => {
      const targetFen = fen || currentFenRef.current
      const trimmed = String(promptText ?? '').trim()
      if (!trimmed || !targetFen) return null

      const activeMode = overrideMode || modeRef.current
      const requestId = ++requestIdRef.current

      if (abortControllerRef.current) {
        abortControllerRef.current.abort()
      }
      const controller = new AbortController()
      abortControllerRef.current = controller

      const userMsg = {
        id: createMessageId('user'),
        role: 'user',
        content: trimmed,
        timestamp: Date.now(),
      }
      const assistantId = createMessageId('assistant')

      const priorHistory = (messagesByFenRef.current[targetFen] || [])
        .filter((m) => String(m.content || '').trim().length > 0)
        .map((m) => ({
          role: m.role,
          content: m.content,
        }))

      const coachPayload = buildCoachPayload({
        fen: targetFen,
        turn,
        historyMoves,
        gameOverInfo,
        mode: activeMode,
        stockfishContext: activeMode === 'hybrid' ? stockfishContext : null,
        locale,
        userMessage: trimmed,
      })

      // Append only the user message upfront; assistant bubble is added once first non-empty delta arrives
      setMessagesByFen((prev) => ({
        ...prev,
        [targetFen]: [...(prev[targetFen] || []), userMsg],
      }))
      setIsStreaming(true)
      setError(null)

      let accumulated = ''

      try {
        const result = await streamAiChat({
          provider,
          apiKey,
          baseUrl,
          model,
          messages: [
            { role: 'system', content: coachPayload.systemPrompt },
            ...priorHistory,
            { role: 'user', content: coachPayload.userMessage },
          ],
          temperature,
          fen: targetFen,
          stockfishContext: coachPayload.stockfishContext,
          mode: activeMode,
          language: coachPayload.language,
          recentMoves: coachPayload.recentMoves,
          gameStatus: coachPayload.gameStatus,
          signal: controller.signal,
          onDelta: (_delta, fullText) => {
            if (requestId !== requestIdRef.current) return
            accumulated = fullText
            if (!fullText.trim()) return
            upsertAssistantMessage(targetFen, assistantId, (existing) => ({
              id: assistantId,
              role: 'assistant',
              content: fullText,
              streaming: true,
              moveValidation: existing?.moveValidation ?? null,
              timestamp: existing?.timestamp ?? Date.now(),
            }))
          },
        })

        if (requestId !== requestIdRef.current) return null

        const finalText = result?.text ?? accumulated
        if (finalText.trim()) {
          const moveValidation = validateAiResponseMoves(finalText, targetFen)
          upsertAssistantMessage(targetFen, assistantId, (existing) => ({
            id: assistantId,
            role: 'assistant',
            content: finalText,
            streaming: false,
            moveValidation,
            timestamp: existing?.timestamp ?? Date.now(),
          }))
          return { text: finalText, moveValidation }
        }

        removeAssistantMessageIfEmpty(targetFen, assistantId)
        return { text: '', moveValidation: null }
      } catch (err) {
        if (requestId !== requestIdRef.current) return null

        if (err?.name === 'AbortError') {
          if (accumulated.trim()) {
            const moveValidation = validateAiResponseMoves(accumulated, targetFen)
            upsertAssistantMessage(targetFen, assistantId, (existing) => ({
              id: assistantId,
              role: 'assistant',
              content: accumulated,
              streaming: false,
              aborted: true,
              moveValidation,
              timestamp: existing?.timestamp ?? Date.now(),
            }))
          } else {
            removeAssistantMessageIfEmpty(targetFen, assistantId)
          }
          return null
        }

        logProviderError(err, apiKey)
        const friendlyError = parseProviderError(err, provider, locale)
        setError(friendlyError)

        // Never leave an empty assistant bubble on error
        if (accumulated.trim()) {
          upsertAssistantMessage(targetFen, assistantId, (existing) => ({
            id: assistantId,
            role: 'assistant',
            content: accumulated,
            streaming: false,
            error: friendlyError,
            moveValidation: validateAiResponseMoves(accumulated, targetFen),
            timestamp: existing?.timestamp ?? Date.now(),
          }))
        } else {
          removeAssistantMessageIfEmpty(targetFen, assistantId)
        }
        return null
      } finally {
        if (requestId === requestIdRef.current) {
          setIsStreaming(false)
          abortControllerRef.current = null
        }
      }
    },
    [upsertAssistantMessage, removeAssistantMessageIfEmpty]
  )

  const stopStreaming = useCallback(() => {
    if (abortControllerRef.current) {
      abortControllerRef.current.abort()
      abortControllerRef.current = null
    }
    setIsStreaming(false)
  }, [])

  const clearChat = useCallback((targetFen) => {
    const key = targetFen ?? currentFenRef.current
    requestIdRef.current += 1
    if (abortControllerRef.current) {
      abortControllerRef.current.abort()
      abortControllerRef.current = null
    }
    setIsStreaming(false)
    setError(null)
    setMessagesByFen((prev) => {
      if (!key) return {}
      const next = { ...prev }
      delete next[key]
      return next
    })
  }, [])

  return {
    messages,
    messagesByFen,
    mode,
    isStreaming,
    error,
    setMode,
    setError,
    sendMessage,
    stopStreaming,
    clearChat,
  }
}
