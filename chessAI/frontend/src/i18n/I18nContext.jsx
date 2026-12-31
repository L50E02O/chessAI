import { createContext, useCallback, useContext, useMemo, useState } from 'react'
import { SUPPORTED_LOCALES, translate } from './translations'

export const LOCALE_STORAGE_KEY = 'chessai:locale'

function readStoredLocale() {
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      const stored = window.localStorage.getItem(LOCALE_STORAGE_KEY)
      if (stored && SUPPORTED_LOCALES.includes(stored)) {
        return stored
      }
    }
  } catch {
    // localStorage unavailable
  }
  return 'en'
}

function writeStoredLocale(locale) {
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      window.localStorage.setItem(LOCALE_STORAGE_KEY, locale)
    }
  } catch {
    // ignore storage errors
  }
}

const defaultContext = {
  locale: 'en',
  setLocale: () => {},
  t: (key, params) => translate('en', key, params),
  isProvided: false,
}

const I18nContext = createContext(defaultContext)

export function I18nProvider({ children, initialLocale }) {
  const [locale, setLocaleState] = useState(() => {
    if (initialLocale && SUPPORTED_LOCALES.includes(initialLocale)) {
      return initialLocale
    }
    return readStoredLocale()
  })

  const setLocale = useCallback((nextLocale) => {
    const normalized = SUPPORTED_LOCALES.includes(nextLocale) ? nextLocale : 'en'
    setLocaleState(normalized)
    writeStoredLocale(normalized)
  }, [])

  const t = useCallback((key, params) => translate(locale, key, params), [locale])

  const value = useMemo(
    () => ({
      locale,
      setLocale,
      t,
      isProvided: true,
    }),
    [locale, setLocale, t]
  )

  return <I18nContext.Provider value={value}>{children}</I18nContext.Provider>
}

export function useI18n() {
  return useContext(I18nContext)
}
