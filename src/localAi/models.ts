/**
 * 本地 AI 模型目录。
 * 只保留一个体积最小、中文可用的 GGUF 量化模型，
 * 通过 llama.cpp（wllama / WASM）在设备本地推理，对话内容不上传服务器。
 */
export interface LocalModel {
  id: string
  name: string
  /** 机构 / 系列，用于副标题 */
  family: string
  /** 量化档位 */
  quant: string
  /** 下载体积（MB，四舍五入） */
  sizeMB: number
  desc: string
  tags: string[]
  /** HuggingFace 仓库 */
  repo: string
  /** 仓库内文件名 */
  file: string
  /** 建议上下文长度 */
  nCtx: number
  recommended?: boolean
}

export const MODELS: LocalModel[] = [
  {
    id: 'qwen2.5-0.5b-q2',
    name: 'Qwen2.5 0.5B 轻量版',
    family: '通义千问',
    quant: 'Q2_K',
    sizeMB: 338,
    desc: '实测体积最小的可用中文模型，约 338MB。日常问答与短对话够用，回答会比大模型朴素。',
    tags: ['最省空间', '中文可用', '低内存'],
    repo: 'bartowski/Qwen2.5-0.5B-Instruct-GGUF',
    file: 'Qwen2.5-0.5B-Instruct-Q2_K.gguf',
    nCtx: 2048,
    recommended: true,
  },
]

export function getModel(id: string): LocalModel | undefined {
  return MODELS.find((m) => m.id === id)
}

/** 国内网络默认走镜像，失败时自动回退官方源 */
export const MIRROR_HOST = 'https://hf-mirror.com'
export const OFFICIAL_HOST = 'https://huggingface.co'

export function modelUrls(m: LocalModel): string[] {
  const path = `/${m.repo}/resolve/main/${m.file}`
  return [`${MIRROR_HOST}${path}`, `${OFFICIAL_HOST}${path}`]
}

export function formatSize(mb: number): string {
  return mb >= 1024 ? `${(mb / 1024).toFixed(2)} GB` : `${mb} MB`
}
