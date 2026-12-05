export type Theme = 'dark' | 'light' | 'system'

const themeKey = 'notanx:theme'
const systemDark = window.matchMedia('(prefers-color-scheme: dark)')

export function readTheme(): Theme {
  const saved = localStorage.getItem(themeKey)
  return saved === 'light' || saved === 'system' ? saved : 'dark'
}

function applyTheme(theme: Theme) {
  document.documentElement.dataset.theme = theme === 'system' ? (systemDark.matches ? 'dark' : 'light') : theme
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
