import { useEffect, useState } from 'react'

/** 主题色：仅替换主色与次主色，保持黑白极简的整体质感 */
export const THEMES = [
  { id: 'ink', name: '墨黑', ink: '#0b0b0c', soft: '#2c2c2e', swatch: '#0b0b0c' },
  { id: 'indigo', name: '靛蓝', ink: '#2243b8', soft: '#3b58c6', swatch: '#2243b8' },
  { id: 'crimson', name: '朱红', ink: '#b3312d', soft: '#c24a44', swatch: '#b3312d' },
  { id: 'pine', name: '松绿', ink: '#1f6f54', soft: '#2f8769', swatch: '#1f6f54' },
  { id: 'amber', name: '琥珀', ink: '#a56a12', soft: '#bb7f22', swatch: '#a56a12' },
  { id: 'violet', name: '黛紫', ink: '#5b3ea8', soft: '#7156bb', swatch: '#5b3ea8' },
] as const

export type ThemeId = (typeof THEMES)[number]['id']
export type LangId = 'zh-CN' | 'zh-TW' | 'en' | 'ja' | 'ko' | 'es'

export const LANGUAGES: { id: LangId; label: string }[] = [
  { id: 'zh-CN', label: '简体中文' },
  { id: 'zh-TW', label: '繁體中文' },
  { id: 'en', label: 'English' },
  { id: 'ja', label: '日本語' },
  { id: 'ko', label: '한국어' },
  { id: 'es', label: 'Español' },
]

export interface Prefs {
  theme: ThemeId
  lang: LangId
}

const KEY = 'geosocia.prefs.v1'
const DEFAULT: Prefs = { theme: 'ink', lang: 'zh-CN' }

let current: Prefs = load()
const listeners = new Set<(p: Prefs) => void>()

function load(): Prefs {
  try {
    const raw = localStorage.getItem(KEY)
    if (!raw) return { ...DEFAULT }
    const parsed = JSON.parse(raw) as Partial<Prefs>
    return {
      theme: THEMES.some((t) => t.id === parsed.theme) ? (parsed.theme as ThemeId) : DEFAULT.theme,
      lang: LANGUAGES.some((l) => l.id === parsed.lang) ? (parsed.lang as LangId) : DEFAULT.lang,
    }
  } catch {
    return { ...DEFAULT }
  }
}

export function getPrefs(): Prefs {
  return current
}

export function applyTheme(theme: ThemeId): void {
  const found = THEMES.find((t) => t.id === theme) ?? THEMES[0]
  const root = document.documentElement
  root.style.setProperty('--ink', found.ink)
  root.style.setProperty('--ink-soft', found.soft)
  root.dataset.theme = found.id
}

export function setPrefs(patch: Partial<Prefs>): void {
  current = { ...current, ...patch }
  try {
    localStorage.setItem(KEY, JSON.stringify(current))
  } catch {
    /* 忽略存储失败 */
  }
  if (patch.theme) applyTheme(current.theme)
  if (patch.lang) document.documentElement.lang = current.lang
  listeners.forEach((fn) => fn(current))
}

export function subscribePrefs(fn: (p: Prefs) => void): () => void {
  listeners.add(fn)
  return () => listeners.delete(fn)
}

export function initPrefs(): void {
  applyTheme(current.theme)
  document.documentElement.lang = current.lang
}

/** 偏好变化时触发组件重渲染 */
export function usePrefs(): Prefs {
  const [prefs, setLocal] = useState<Prefs>(current)
  useEffect(() => subscribePrefs(setLocal), [])
  return prefs
}
