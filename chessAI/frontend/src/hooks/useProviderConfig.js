import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import {
  clearProviderKey,
  hasPersistedKey,
  loadProviderKey,
  saveProviderKey,
} from '../lib/byokStorage'
import { filterCompatibleModels, isCompatibleChatModel } from '../lib/modelFilter'
import { AI_PROVIDERS, fetchProviderModels, getProviderMeta } from '../services/aiClient'

export const GUIDANCE_STORAGE_KEY = 'chessai:bestMoveGuidance'
export const AUTO_ANALYZE_STORAGE_KEY = 'chessai:autoAnalyze'
export const ORIENTATION_STORAGE_KEY = 'chessai:orientation'

const VALID_GUIDANCES = ['both', 'white', 'black', 'off']
const VALID_ORIENTATIONS = ['auto', 'front', 'back']

function readStorage(key) {
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      return window.localStorage.getItem(key)
    }
  } catch {
    // localStorage unavailable
  }
  return null
}

function writeStorage(key, value) {
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      window.localStorage.setItem(key, String(value))
    }
  } catch {
    // ignore storage errors
  }
}

function readInitialGuidance() {
  const stored = readStorage(GUIDANCE_STORAGE_KEY)
  return VALID_GUIDANCES.includes(stored) ? stored : 'both'
}

function readInitialAutoAnalyze() {
  const stored = readStorage(AUTO_ANALYZE_STORAGE_KEY)
  if (stored === 'false') return false
  if (stored === 'true') return true
  return true
}

function readInitialOrientation() {
  const stored = readStorage(ORIENTATION_STORAGE_KEY)
  return VALID_ORIENTATIONS.includes(stored) ? stored : 'auto'
}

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
  const [selectedModel, setSelectedModelState] = useState('')
  const [manualModelId, setManualModelIdState] = useState('')
  const [depth, setDepthState] = useState(15)
  const [temperature, setTemperatureState] = useState(0.3)

  const [bestMoveGuidance, setBestMoveGuidanceState] = useState(readInitialGuidance)
  const [autoAnalyze, setAutoAnalyzeState] = useState(readInitialAutoAnalyze)
  const [boardOrientation, setBoardOrientationState] = useState(readInitialOrientation)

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

  const rawActiveModel = useMemo(
    () => manualModelId.trim() || selectedModel,
    [manualModelId, selectedModel]
  )

  const isActiveModelCompatible = useMemo(
    () => !rawActiveModel || isCompatibleChatModel(rawActiveModel),
    [rawActiveModel]
  )

  const activeModel = useMemo(
    () => (isActiveModelCompatible ? rawActiveModel : ''),
    [isActiveModelCompatible, rawActiveModel]
  )

  const setSelectedModel = useCallback((modelId) => {
    const trimmed = String(modelId ?? '').trim()
    if (trimmed && !isCompatibleChatModel(trimmed)) {
      setModelsError('Selected model is not compatible with standard text chat.')
      return
    }
    setModelsError(null)
    setSelectedModelState(trimmed)
  }, [])

  const setManualModelId = useCallback((modelId) => {
    const value = String(modelId ?? '')
    setManualModelIdState(value)
    if (value.trim() && !isCompatibleChatModel(value.trim())) {
      setModelsError('Selected model is not compatible with standard text chat.')
    } else {
      setModelsError(null)
    }
  }, [])

  const setProvider = useCallback((nextProvider) => {
    const meta = getProviderMeta(nextProvider)
    setProviderState(meta.id)
    setApiKeyState(loadProviderKey(meta.id))
    setPersistConsentState(hasPersistedKey(meta.id))
    setBaseUrl(meta.defaultBaseUrl)
    setModels([])
    setSelectedModelState('')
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

  const setBestMoveGuidance = useCallback((nextGuidance) => {
    const normalized = VALID_GUIDANCES.includes(nextGuidance) ? nextGuidance : 'both'
    setBestMoveGuidanceState(normalized)
    writeStorage(GUIDANCE_STORAGE_KEY, normalized)
  }, [])

  const setAutoAnalyze = useCallback((nextAuto) => {
    const flag = Boolean(nextAuto)
    setAutoAnalyzeState(flag)
    writeStorage(AUTO_ANALYZE_STORAGE_KEY, flag)
  }, [])

  const setBoardOrientation = useCallback((nextOrientation) => {
    const normalized = VALID_ORIENTATIONS.includes(nextOrientation) ? nextOrientation : 'auto'
    setBoardOrientationState(normalized)
    writeStorage(ORIENTATION_STORAGE_KEY, normalized)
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
        const rawList = await fetchProviderModels({
          provider,
          apiKey,
          baseUrl,
          forceRefresh,
          signal: controller.signal,
        })

        if (requestId !== requestIdRef.current) return null

        const list = filterCompatibleModels(rawList)
        setModels(list)
        if (list.length > 0) {
          setSelectedModelState((prev) =>
            prev && isCompatibleChatModel(prev) && list.some((m) => m.id === prev)
              ? prev
              : list[0].id
          )
        } else {
          setSelectedModelState('')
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
    isActiveModelCompatible,
    depth,
    temperature,
    bestMoveGuidance,
    autoAnalyze,
    boardOrientation,
    setProvider,
    setApiKey,
    setPersistConsent,
    clearKey,
    setBaseUrl,
    setSelectedModel,
    setManualModelId,
    setDepth,
    setTemperature,
    setBestMoveGuidance,
    setAutoAnalyze,
    setBoardOrientation,
    discoverModels,
  }
}
