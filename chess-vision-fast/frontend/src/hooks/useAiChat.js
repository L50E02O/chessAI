import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { streamAiChat } from '../services/aiClient'
import { validateAiResponseMoves } from '../lib/moveValidator'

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

  const updateAssistantMessage = useCallback((fenKey, assistantId, updater) => {
    setMessagesByFen((prev) => {
      const list = prev[fenKey] || []
      const nextList = list.map((msg) =>
        msg.id === assistantId ? updater(msg) : msg
      )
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
        fen = currentFen,
        stockfishContext = null,
        mode: overrideMode,
      } = {}
    ) => {
      const trimmed = String(promptText ?? '').trim()
      if (!trimmed || !fen) return null

      const activeMode = overrideMode || mode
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
      const assistantPlaceholder = {
        id: assistantId,
        role: 'assistant',
        content: '',
        streaming: true,
        moveValidation: null,
        timestamp: Date.now(),
      }

      const priorHistory = (messagesByFen[fen] || []).map((m) => ({
        role: m.role,
        content: m.content,
      }))

      setMessagesByFen((prev) => ({
        ...prev,
        [fen]: [...(prev[fen] || []), userMsg, assistantPlaceholder],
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
          messages: [...priorHistory, { role: 'user', content: trimmed }],
          temperature,
          fen,
          stockfishContext,
          mode: activeMode,
          signal: controller.signal,
          onDelta: (_delta, fullText) => {
            if (requestId !== requestIdRef.current) return
            accumulated = fullText
            updateAssistantMessage(fen, assistantId, (msg) => ({
              ...msg,
              content: fullText,
            }))
          },
        })

        if (requestId !== requestIdRef.current) return null

        const finalText = result?.text ?? accumulated
        const moveValidation = validateAiResponseMoves(finalText, fen)

        updateAssistantMessage(fen, assistantId, (msg) => ({
          ...msg,
          content: finalText,
          streaming: false,
          moveValidation,
        }))

        return { text: finalText, moveValidation }
      } catch (err) {
        if (requestId !== requestIdRef.current) return null

        if (err?.name === 'AbortError') {
          const moveValidation = validateAiResponseMoves(accumulated, fen)
          updateAssistantMessage(fen, assistantId, (msg) => ({
            ...msg,
            content: accumulated,
            streaming: false,
            aborted: true,
            moveValidation,
          }))
          return null
        }

        const errMsg = err?.message || 'AI chat request failed'
        setError(errMsg)
        updateAssistantMessage(fen, assistantId, (msg) => ({
          ...msg,
          streaming: false,
          error: errMsg,
          moveValidation: validateAiResponseMoves(accumulated, fen),
        }))
        return null
      } finally {
        if (requestId === requestIdRef.current) {
          setIsStreaming(false)
          abortControllerRef.current = null
        }
      }
    },
    [currentFen, mode, messagesByFen, updateAssistantMessage]
  )

  const stopStreaming = useCallback(() => {
    if (abortControllerRef.current) {
      abortControllerRef.current.abort()
      abortControllerRef.current = null
    }
    setIsStreaming(false)
  }, [])

  const clearChat = useCallback(
    (targetFen = currentFen) => {
      requestIdRef.current += 1
      if (abortControllerRef.current) {
        abortControllerRef.current.abort()
        abortControllerRef.current = null
      }
      setIsStreaming(false)
      setError(null)
      setMessagesByFen((prev) => {
        if (!targetFen) return {}
        const next = { ...prev }
        delete next[targetFen]
        return next
      })
    },
    [currentFen]
  )

  return {
    messages,
    messagesByFen,
    mode,
    isStreaming,
    error,
    setMode,
    sendMessage,
    stopStreaming,
    clearChat,
  }
}
