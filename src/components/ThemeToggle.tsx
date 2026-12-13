import { Moon, Sun } from 'lucide-react'
import { useState } from 'react'

type Theme = 'dark' | 'light'

/** index.html applies the saved theme before the first paint; this switches and remembers it. */
export function ThemeToggle() {
  const [theme, setTheme] = useState<Theme>(() =>
    document.documentElement.dataset.theme === 'light' ? 'light' : 'dark',
  )
  const next: Theme = theme === 'dark' ? 'light' : 'dark'

  function toggle() {
    document.documentElement.dataset.theme = next
    document
      .querySelector('meta[name="theme-color"]')
      ?.setAttribute('content', next === 'light' ? '#FFFFFF' : '#0F172A')
    try {
      localStorage.setItem('theme', next)
    } catch {
      // Storage is blocked: the choice still lasts until the page is closed.
    }
    setTheme(next)
  }

  const Icon = next === 'light' ? Sun : Moon
  return (
    <button type="button" className="btn-icon" onClick={toggle} aria-label={`Switch to ${next} theme`} title={`Switch to ${next} theme`}>
      <Icon className="size-5" aria-hidden />
    </button>
  )
}
