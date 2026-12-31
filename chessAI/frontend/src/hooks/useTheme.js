import { useCallback, useEffect, useState } from 'react'

export const THEME_STORAGE_KEY = 'chessai:theme'

function resolveInitialTheme() {
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      const stored = window.localStorage.getItem(THEME_STORAGE_KEY)
      if (stored === 'light' || stored === 'dark') {
        return stored
      }
    }
  } catch {
    // localStorage unavailable
  }

  try {
    if (typeof window !== 'undefined' && typeof window.matchMedia === 'function') {
      return window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light'
    }
  } catch {
    // matchMedia unavailable
  }

  return 'light'
}

export function useTheme() {
  const [theme, setThemeState] = useState(resolveInitialTheme)

  useEffect(() => {
    try {
      if (typeof document !== 'undefined' && document.documentElement) {
        document.documentElement.classList.toggle('dark', theme === 'dark')
      }
    } catch {
      // ignore DOM errors in non-browser environments
    }

    try {
      if (typeof window !== 'undefined' && window.localStorage) {
        window.localStorage.setItem(THEME_STORAGE_KEY, theme)
      }
    } catch {
      // ignore storage errors
    }
  }, [theme])

  const setTheme = useCallback((nextTheme) => {
    setThemeState(nextTheme === 'dark' ? 'dark' : 'light')
  }, [])

  const toggleTheme = useCallback(() => {
    setThemeState((prev) => (prev === 'dark' ? 'light' : 'dark'))
  }, [])

  return {
    theme,
    isDark: theme === 'dark',
    setTheme,
    toggleTheme,
  }
}
