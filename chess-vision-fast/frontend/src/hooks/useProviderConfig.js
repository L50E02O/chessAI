import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import {
  clearProviderKey,
  hasPersistedKey,
  loadProviderKey,
  saveProviderKey,
} from '../lib/byokStorage'
import { AI_PROVIDERS, fetchProviderModels, getProviderMeta } from '../services/aiClient'

function clamp(value, min, max) {
  const num = Number(value)
  if (Number.isNaN(num)) return min
  return Math.min(max, Math.max(min, num))
}

export function useProviderConfig(initialProvider = 'openai') {
  const [provider, setProviderState] = useState(initialProvider)
  const [apiKey, setApiKeyState] = useState(() => loadProviderKey(initialProvider))
  const [persistConsent, setPersistConsentState] = useState(() =>
    hasPersistedKey(initialProvider)
  )
  const [baseUrl, setBaseUrl] = useState(
    () => getProviderMeta(initialProvider).defaultBaseUrl
  )
  const [models, setModels] = useState([])
  const [modelsLoading, setModelsLoading] = useState(false)
  const [modelsError, setModelsError] = useState(null)
  const [selectedModel, setSelectedModel] = useState('')
  const [manualModelId, setManualModelId] = useState('')
  const [depth, setDepthState] = useState(15)
  const [temperature, setTemperatureState] = useState(0.3)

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

  const providerMeta = useMemo(() => getProviderMeta(provider), [provider])

  const activeModel = useMemo(
    () => manualModelId.trim() || selectedModel,
    [manualModelId, selectedModel]
  )

  const setProvider = useCallback((nextProvider) => {
    const meta = getProviderMeta(nextProvider)
    setProviderState(meta.id)
    setApiKeyState(loadProviderKey(meta.id))
    setPersistConsentState(hasPersistedKey(meta.id))
    setBaseUrl(meta.defaultBaseUrl)
    setModels([])
    setSelectedModel('')
    setModelsError(null)
  }, [])

  const setApiKey = useCallback(
    (nextKey) => {
      setApiKeyState(nextKey)
      saveProviderKey(provider, nextKey, persistConsent)
    },
    [provider, persistConsent]
  )

  const setPersistConsent = useCallback(
    (consent) => {
      const flag = Boolean(consent)
      setPersistConsentState(flag)
      saveProviderKey(provider, apiKey, flag)
    },
    [provider, apiKey]
  )

  const clearKey = useCallback(() => {
    clearProviderKey(provider)
    setApiKeyState('')
    setPersistConsentState(false)
  }, [provider])

  const setDepth = useCallback((val) => {
    setDepthState(Math.round(clamp(val, 8, 22)))
  }, [])

  const setTemperature = useCallback((val) => {
    setTemperatureState(Math.round(clamp(val, 0, 1) * 100) / 100)
  }, [])

  const discoverModels = useCallback(
    async (forceRefresh = false) => {
      const requestId = ++requestIdRef.current
      if (abortControllerRef.current) {
        abortControllerRef.current.abort()
      }
      const controller = new AbortController()
      abortControllerRef.current = controller

      setModelsLoading(true)
      setModelsError(null)

      try {
        const list = await fetchProviderModels({
          provider,
          apiKey,
          baseUrl,
          forceRefresh,
          signal: controller.signal,
        })

        if (requestId !== requestIdRef.current) return null

        setModels(list)
        if (list.length > 0) {
          setSelectedModel((prev) =>
            list.some((m) => m.id === prev) ? prev : list[0].id
          )
        }
        return list
      } catch (err) {
        if (requestId !== requestIdRef.current) return null
        if (err?.name === 'AbortError') return null
        setModelsError(err?.message || 'Failed to discover models')
        return null
      } finally {
        if (requestId === requestIdRef.current) {
          setModelsLoading(false)
          abortControllerRef.current = null
        }
      }
    },
    [provider, apiKey, baseUrl]
  )

  return {
    providers: AI_PROVIDERS,
    provider,
    providerMeta,
    apiKey,
    persistConsent,
    baseUrl,
    models,
    modelsLoading,
    modelsError,
    selectedModel,
    manualModelId,
    activeModel,
    depth,
    temperature,
    setProvider,
    setApiKey,
    setPersistConsent,
    clearKey,
    setBaseUrl,
    setSelectedModel,
    setManualModelId,
    setDepth,
    setTemperature,
    discoverModels,
  }
}
