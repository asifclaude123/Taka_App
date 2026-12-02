export type Theme = 'auto' | 'white' | 'green'
const KEY = 'taka-theme'

export const getTheme = (): Theme => (localStorage.getItem(KEY) as Theme) || 'auto'

export function applyTheme(t: Theme = getTheme()) {
  const root = document.documentElement
  if (t === 'auto') root.removeAttribute('data-theme')
  else root.setAttribute('data-theme', t === 'green' ? 'green' : 'white')
  const dark = t === 'green' || (t === 'auto' && matchMedia('(prefers-color-scheme: dark)').matches)
  document.querySelector('meta[name="theme-color"]')?.setAttribute('content', dark ? '#0B1F14' : '#F2F0E5')
}

export function setTheme(t: Theme) { localStorage.setItem(KEY, t); applyTheme(t) }

matchMedia('(prefers-color-scheme: dark)').addEventListener('change', () => applyTheme())
