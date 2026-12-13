import type { Wllama, WllamaChatMessage } from '@wllama/wllama'

/**
 * 本地推理引擎：llama.cpp 的 WASM 版（wllama），单线程运行，
 * 模型文件只在设备本地读取，不发起任何网络请求。
 */
let instance: Wllama | null = null
let loadedId: string | null = null
let loadingPromise: Promise<void> | null = null

function wasmUrl(): string {
  return new URL('wllama/wllama.wasm', document.baseURI).href
}

export function loadedModelId(): string | null {
  return loadedId
}

export async function loadLocalModel(
  id: string,
  blob: Blob,
  nCtx: number,
  onPhase: (text: string) => void,
): Promise<void> {
  if (loadedId === id && instance) return
  if (loadingPromise) await loadingPromise

  loadingPromise = (async () => {
    onPhase('正在初始化推理引擎')
    if (!instance) {
      const { Wllama } = await import('@wllama/wllama')
      instance = new Wllama({ 'single-thread/wllama.wasm': wasmUrl() })
    }
    if (loadedId) {
      try {
        await instance.exit()
      } catch {
        /* 旧模型释放失败不影响后续加载 */
      }
      loadedId = null
    }
    onPhase('正在把模型载入内存')
    await instance.loadModel([blob], { n_ctx: nCtx, n_batch: 256, flash_attn: true })
    loadedId = id
  })()

  try {
    await loadingPromise
  } finally {
    loadingPromise = null
  }
}

export async function unloadLocalModel(): Promise<void> {
  if (!instance) return
  try {
    await instance.exit()
  } catch {
    /* ignore */
  }
  instance = null
  loadedId = null
}

export async function chatCompletion(
  messages: WllamaChatMessage[],
  onText: (text: string) => void,
  signal: AbortSignal,
): Promise<string> {
  if (!instance) throw new Error('模型尚未加载')
  return instance.createChatCompletion(messages, {
    nPredict: 320,
    useCache: true,
    abortSignal: signal,
    sampling: { temp: 0.7, top_k: 40, top_p: 0.9, penalty_repeat: 1.08 },
    onNewToken: (_token, _piece, currentText) => onText(currentText),
  })
}
