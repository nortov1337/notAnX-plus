import { useSyncExternalStore } from 'react'

export type Theme = 'dark' | 'light' | 'system'
export type ResolvedTheme = 'dark' | 'light'

const themeKey = 'notanx:theme'
const systemDark = window.matchMedia('(prefers-color-scheme: dark)')
const listeners = new Set<() => void>()

export function readTheme(): Theme {
  const saved = localStorage.getItem(themeKey)
  return saved === 'light' || saved === 'system' ? saved : 'dark'
}

function resolve(theme: Theme): ResolvedTheme {
  return theme === 'system' ? (systemDark.matches ? 'dark' : 'light') : theme
}

function applyTheme(theme: Theme) {
  document.documentElement.dataset.theme = resolve(theme)
  for (const listener of listeners) listener()
}

export function readResolvedTheme(): ResolvedTheme {
  return resolve(readTheme())
}

export function saveTheme(theme: Theme) {
  localStorage.setItem(themeKey, theme)
  applyTheme(theme)
}

export function initializeTheme() {
  applyTheme(readTheme())
  systemDark.addEventListener('change', () => applyTheme(readTheme()))
  window.addEventListener('storage', (event) => {
    if (event.key === themeKey || event.key === null) applyTheme(readTheme())
  })
}

function subscribe(listener: () => void) {
  listeners.add(listener)
  return () => listeners.delete(listener)
}

export function useResolvedTheme(): ResolvedTheme {
  return useSyncExternalStore(subscribe, readResolvedTheme)
}
