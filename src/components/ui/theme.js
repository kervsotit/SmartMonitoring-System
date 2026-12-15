const key = 'smartsales.theme'

export function initializeTheme() {
  try {
    document.documentElement.dataset.theme = localStorage.getItem(key) === 'dark' ? 'dark' : 'light'
  } catch {
    document.documentElement.dataset.theme = 'light'
  }
}

export function setTheme(theme) {
  document.documentElement.dataset.theme = theme
  try {
    localStorage.setItem(key, theme)
  } catch {
    // The selected theme still works for this tab when storage is blocked.
  }
}
