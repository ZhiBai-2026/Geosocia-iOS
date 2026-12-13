import type { Backend, BackendMode } from './types'
import { localBackend } from './local'
import { createSupabaseBackend } from './supabase'

function resolveBackend(): Backend {
  const url = import.meta.env.VITE_SUPABASE_URL?.trim()
  const anonKey = import.meta.env.VITE_SUPABASE_ANON_KEY?.trim()

  if (url && anonKey) {
    try {
      return createSupabaseBackend(url, anonKey)
    } catch (err) {
      console.warn('Supabase 初始化失败，已回退到本地模式', err)
    }
  }
  return localBackend
}

/**
 * 默认使用本地存储；配置 VITE_SUPABASE_URL 与 VITE_SUPABASE_ANON_KEY
 * 后自动切换到 Supabase 后端，无需修改页面代码。
 */
export const backend: Backend = resolveBackend()
export const backendMode: BackendMode = backend.mode
export type { Backend, BackendMode }
