/** 本地 AI 的持久化：模型文件放在 Cache Storage，设置与对话放在 localStorage。 */

const CACHE_NAME = 'geosocia-local-models-v1'
const KEY_PREFIX = '/__local_ai__/model/'

export interface DownloadProgress {
  received: number
  total: number
}

export function canStoreModels(): boolean {
  return typeof caches !== 'undefined'
}

export async function modelBytes(id: string): Promise<number | null> {
  if (!canStoreModels()) return null
  const cache = await caches.open(CACHE_NAME)
  const res = await cache.match(KEY_PREFIX + id)
  if (!res) return null
  const len = res.headers.get('content-length')
  if (len && Number(len) > 0) return Number(len)
  const blob = await res.blob()
  return blob.size
}

export async function modelBlob(id: string): Promise<Blob | null> {
  if (!canStoreModels()) return null
  const cache = await caches.open(CACHE_NAME)
  const res = await cache.match(KEY_PREFIX + id)
  if (!res) return null
  return res.blob()
}

export async function deleteModel(id: string): Promise<void> {
  if (!canStoreModels()) return
  const cache = await caches.open(CACHE_NAME)
  await cache.delete(KEY_PREFIX + id)
}

/**
 * 下载模型到 Cache Storage。按顺序尝试多个源（镜像 -> 官方），
 * 只在成功后写入缓存，失败不会留下半截文件。
 */
export async function downloadModel(
  id: string,
  urls: string[],
  onProgress: (p: DownloadProgress) => void,
  signal?: AbortSignal,
): Promise<void> {
  if (!canStoreModels()) throw new Error('当前环境不支持本地模型缓存')
  const cache = await caches.open(CACHE_NAME)
  let lastError: unknown = null

  for (const url of urls) {
    try {
      const res = await fetch(url, { signal, mode: 'cors', credentials: 'omit' })
      if (!res.ok || !res.body) throw new Error(`下载失败（HTTP ${res.status}）`)
      const total = Number(res.headers.get('content-length') ?? 0)
      let received = 0
      const reader = res.body.getReader()
      const stream = new ReadableStream<Uint8Array>({
        async pull(controller) {
          const { done, value } = await reader.read()
          if (done) {
            controller.close()
            return
          }
          received += value.byteLength
          onProgress({ received, total })
          controller.enqueue(value)
        },
        cancel(reason) {
          void reader.cancel(reason)
        },
      })
      const headers = new Headers()
      headers.set('content-type', 'application/octet-stream')
      if (total > 0) headers.set('content-length', String(total))
      await cache.put(KEY_PREFIX + id, new Response(stream, { headers }))
      return
    } catch (err) {
      if ((err as Error).name === 'AbortError') throw err
      lastError = err
    }
  }
  throw lastError instanceof Error ? lastError : new Error('模型下载失败，请检查网络后重试')
}

export async function storageUsage(): Promise<{ usage: number; quota: number } | null> {
  if (!navigator.storage?.estimate) return null
  const est = await navigator.storage.estimate()
  return { usage: est.usage ?? 0, quota: est.quota ?? 0 }
}

/* ---------------- 设置 ---------------- */

export function readJSON<T>(key: string, fallback: T): T {
  try {
    const raw = localStorage.getItem(key)
    if (!raw) return fallback
    return JSON.parse(raw) as T
  } catch {
    return fallback
  }
}

export function writeJSON(key: string, value: unknown): void {
  try {
    localStorage.setItem(key, JSON.stringify(value))
  } catch {
    /* 存储已满时静默失败，不影响聊天 */
  }
}

export interface ChatTurn {
  role: 'user' | 'assistant'
  content: string
}

export function loadHistory(modelId: string): ChatTurn[] {
  const list = readJSON<ChatTurn[]>(`geosocia.localai.history.${modelId}`, [])
  return Array.isArray(list) ? list.slice(-40) : []
}

export function saveHistory(modelId: string, turns: ChatTurn[]): void {
  writeJSON(`geosocia.localai.history.${modelId}`, turns.slice(-40))
}

/** 清理目录里已经不存在的旧模型缓存，避免占用空间 */
export async function pruneModels(validIds: string[]): Promise<void> {
  if (!canStoreModels()) return
  const cache = await caches.open(CACHE_NAME)
  const keys = await cache.keys()
  const keep = new Set(validIds.map((id) => new URL(KEY_PREFIX + id, location.origin).href))
  await Promise.all(
    keys
      .filter((req) => req.url.includes('/__local_ai__/model/') && !keep.has(req.url))
      .map((req) => cache.delete(req)),
  )
}
